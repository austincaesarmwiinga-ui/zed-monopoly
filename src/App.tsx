import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Box,
  ChevronLeft,
  ChevronRight,
  Dices,
  Drum,
  FastForward,
  Handshake,
  Home,
  KeyRound,
  Landmark,
  Maximize2,
  MessageCircle,
  Minimize2,
  RotateCcw,
  Send,
  Settings,
  Smartphone,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { ActionModals } from './components/ActionModals';
import {
  ActiveDiceOverlay,
  Board,
  BoardCameraEffect,
  BoardViewMode,
  MovingTokenState,
} from './components/Board';
import { DeedModal } from './components/DeedModal';
import { DiceThrowVector } from './components/Dice3D';
import { OnlineLobby } from './components/OnlineLobby';
import { PlayerHudCard } from './components/PlayerHudCard';
import { PropertiesModal } from './components/PropertiesModal';
import { SetupScreen } from './components/SetupScreen';
import { TradeModal } from './components/TradeModal';
import { JAIL_BAIL, ZAMBIA_BOARD, ZAMBIA_TOKENS, formatKwacha } from './data/zambiaBoard';
import { runBotStep, shouldBotLeaveJail } from './engine/botAI';
import {
  ensureBotPersonalities,
  generateBotChatterForTransition,
  generateBotRepliesToUser,
  makeChatMessage,
} from './engine/botPersonality';
import {
  buildHouse,
  buyCurrentProperty,
  canBuildHouse,
  canSellHouse,
  createInitialGameState,
  declareBankruptcy,
  dismissPendingTrade,
  endTurn,
  executeTrade,
  getCardMovePlan,
  hasFullColorSet,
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
import { getRoomCodeFromUrl, useOnlineRoom } from './online/useOnlineRoom';
import { ChatMessage, ColorGroup, GameState, HouseRules, PlayerSetupConfig, TabletopNotice } from './types/game';
import type { OnlineActionBroadcast } from './types/online';
import { soundManager } from './utils/sound';
import { clearSavedGameState, loadGameState, saveGameState } from './utils/storage';

const QUICK_REACTIONS = ['Good roll', 'Nice trade', 'Ouch', 'No mercy'] as const;

const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));
const VIEW_MODE_KEY = 'zambia_monopoly_view_mode_v1';

function loadViewMode(): BoardViewMode {
  try {
    const raw = window.localStorage.getItem(VIEW_MODE_KEY);
    if (raw === 'flat' || raw === '3d') return raw;
  } catch {
    // Ignore storage errors
  }
  return '3d';
}

function useViewportLayout() {
  const getLayout = () => {
    if (typeof window === 'undefined') {
      return { isPhoneLandscape: false, isPhonePortrait: false, isDesktop: true };
    }
    const w = window.innerWidth;
    const h = window.innerHeight;
    const isPhoneLandscape = w > h && h <= 540;
    const isPhonePortrait = h >= w && w < 640;
    const isDesktop = !isPhoneLandscape && !isPhonePortrait && w >= 768 && h > 540;
    return {
      isPhoneLandscape,
      isPhonePortrait,
      isDesktop,
    };
  };

  const [layout, setLayout] = useState(getLayout);

  useEffect(() => {
    const onResize = () => setLayout(getLayout());
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  return layout;
}

export function App() {
  const { isPhoneLandscape, isPhonePortrait, isDesktop } = useViewportLayout();
  const [dismissRotatePrompt, setDismissRotatePrompt] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const online = useOnlineRoom();
  const isOnlineLobby = Boolean(online.room && online.room.status === 'lobby');
  const isOnlinePlaying = Boolean(
    online.room && online.room.status !== 'lobby' && online.room.gameState,
  );

  const [localGameState, setGameState] = useState<GameState | null>(null);
  const [displayedOnlineState, setDisplayedOnlineState] = useState<GameState | null>(null);
  const gameState = isOnlinePlaying
    ? (displayedOnlineState ?? online.room!.gameState!)
    : localGameState;

  const [hasSavedGame, setHasSavedGame] = useState<boolean>(() => Boolean(loadGameState()));
  const [sfxEnabled, setSfxEnabled] = useState<boolean>(() => soundManager.sfxEnabled);
  const [drumsEnabled, setDrumsEnabled] = useState<boolean>(() => soundManager.drumsEnabled);
  const [drumVolume, setDrumVolume] = useState<number>(() => soundManager.drumVolume);
  const [viewMode, setViewMode] = useState<BoardViewMode>(() => loadViewMode());
  const [speedMultiplier, setSpeedMultiplier] = useState<1 | 2>(1);

  // Physics dice, weighted token hops/glides, 3D camera swoops, flying/dismissing cards & tabletop event slip states
  const [isAnimatingRoll, setIsAnimatingRoll] = useState(false);
  const [isDismissingCard, setIsDismissingCard] = useState(false);
  const [diceOverlay, setDiceOverlay] = useState<ActiveDiceOverlay | null>(null);
  const [movingToken, setMovingToken] = useState<MovingTokenState | null>(null);
  const [cameraFocusPos, setCameraFocusPos] = useState<number | null>(null);
  const [cameraEffect, setCameraEffect] = useState<BoardCameraEffect>('none');
  const [flyingCardDeck, setFlyingCardDeck] = useState<'chance' | 'chest' | null>(null);
  const [landingSpaceId, setLandingSpaceId] = useState<number | null>(null);
  const [activeNotice, setActiveNotice] = useState<TabletopNotice | null>(null);
  const [passGoPopKey, setPassGoPopKey] = useState<number | null>(null);
  const [onlineNameDraft, setOnlineNameDraft] = useState<string>(online.nickname);

  const [selectedSpaceId, setSelectedSpaceId] = useState<number | null>(null);
  const [showProperties, setShowProperties] = useState(false);
  const [boardBuildMode, setBoardBuildMode] = useState<'none' | 'build' | 'sell'>('none');
  const [isPickingTradePartner, setIsPickingTradePartner] = useState(false);
  const [tradePartnerId, setTradePartnerId] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showLogDrawer, setShowLogDrawer] = useState(false);
  const [showChatPopup, setShowChatPopup] = useState(false);
  const [chatDraft, setChatDraft] = useState('');
  const [lastSeenChatCount, setLastSeenChatCount] = useState(0);
  const [botsMuted, setBotsMuted] = useState(false);
  const desktopChatEndRef = useRef<HTMLDivElement | null>(null);
  const popupChatEndRef = useRef<HTMLDivElement | null>(null);
  const prevLocalStateForChatRef = useRef<GameState | null>(null);
  const botChatTimersRef = useRef<number[]>([]);

  // Floating cash deltas per player
  const [cashDeltas, setCashDeltas] = useState<Record<string, { amount: number; key: number }>>({});
  const prevCashRef = useRef<Record<string, number>>({});
  const lastNoticeSeqRef = useRef<number>(0);
  const lastOnlineActionSeqRef = useRef<number>(0);
  const lastOnlineRollSeqRef = useRef<number>(0);
  const lastProcessedOnlineGsRef = useRef<GameState | null>(null);
  const pendingOnlineStateRef = useRef<GameState | null>(null);
  const onlineAnimQueueRef = useRef<Array<{ action: OnlineActionBroadcast; targetState: GameState }>>([]);
  const pendingOnlineThrowRef = useRef<DiceThrowVector | null>(null);
  const isOnlineAnimatingRef = useRef<boolean>(false);
  const animSessionRef = useRef(0);
  const speedRef = useRef<1 | 2>(1);

  useEffect(() => {
    setOnlineNameDraft(online.nickname);
  }, [online.nickname]);

  // Auto-join an online room if opened via a shareable ?room=CODE invite link
  useEffect(() => {
    const code = getRoomCodeFromUrl();
    if (code) {
      void online.joinRoom(code);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Reusable token path choreographer:
   *  - Normal rolls & short card moves (<= 5 spaces): weighted step-by-step hops
   *  - Far card advances (>= 6 spaces): smooth continuous perimeter glide around corners
   *  - Triggers the +K2,000 GO pop & sound right as the token crosses Space 0
   */
  const animateTokenPath = useCallback(
    async (
      sessionId: number,
      playerId: string,
      fromPos: number,
      direction: 'forward' | 'backward',
      steps: number,
      opts?: { triggerGoPop?: boolean; forceHop?: boolean },
    ): Promise<boolean> => {
      if (steps <= 0) return true;
      const spd = speedRef.current;
      const useGlide = !opts?.forceHop && steps >= 6;
      const stepDelta = direction === 'backward' ? -1 : 1;
      let currentPos = fromPos;

      setCameraFocusPos(currentPos);
      await wait(Math.round((useGlide ? 180 : 220) / spd));
      if (animSessionRef.current !== sessionId) return false;

      if (useGlide) {
        const stepMs = Math.round(Math.max(52, Math.min(92, 1320 / steps)) / spd);
        for (let step = 1; step <= steps; step++) {
          const nextPos = (currentPos + stepDelta + 40) % 40;
          setMovingToken({
            playerId,
            displayPos: nextPos,
            fromPos: currentPos,
            stepKey: Date.now() + step,
            hopDurationMs: stepMs,
            mode: 'glide',
          });
          setCameraFocusPos(nextPos);
          setLandingSpaceId(nextPos);

          if (direction === 'forward' && nextPos === 0 && opts?.triggerGoPop !== false) {
            const popId = Date.now();
            setPassGoPopKey(popId);
            soundManager.play('go');
            window.setTimeout(() => {
              setPassGoPopKey((cur) => (cur === popId ? null : cur));
            }, 1500);
          }

          currentPos = nextPos;
          await wait(stepMs);
          if (animSessionRef.current !== sessionId) return false;
        }
        soundManager.playHop(steps, true);
        return true;
      }

      const hopMs = Math.round(340 / spd);
      for (let step = 1; step <= steps; step++) {
        const nextPos = (currentPos + stepDelta + 40) % 40;
        const isFinal = step === steps;
        setMovingToken({
          playerId,
          displayPos: nextPos,
          fromPos: currentPos,
          stepKey: Date.now() + step,
          hopDurationMs: hopMs,
          mode: 'hop',
        });
        setCameraFocusPos(nextPos);
        setLandingSpaceId(nextPos);
        soundManager.playHop(step, isFinal);

        if (direction === 'forward' && nextPos === 0 && opts?.triggerGoPop !== false) {
          const popId = Date.now();
          setPassGoPopKey(popId);
          soundManager.play('go');
          window.setTimeout(() => {
            setPassGoPopKey((cur) => (cur === popId ? null : cur));
          }, 1500);
        }

        currentPos = nextPos;
        await wait(hopMs);
        if (animSessionRef.current !== sessionId) return false;
      }
      return true;
    },
    [],
  );

  /**
   * Police Cruiser Escort to Jail (Space 10):
   * Glides along the shortest board perimeter around corners (never cutting across the center,
   * never paying GO) with flashing red/blue roof lights and a short muted siren chirp.
   */
  const animatePoliceEscort = useCallback(
    async (sessionId: number, playerId: string, fromPos: number): Promise<boolean> => {
      const spd = speedRef.current;
      const forwardSteps = (10 - fromPos + 40) % 40;
      const backwardSteps = (fromPos - 10 + 40) % 40;
      const direction: 'forward' | 'backward' =
        forwardSteps <= backwardSteps ? 'forward' : 'backward';
      const steps = Math.min(forwardSteps, backwardSteps);
      const stepDelta = direction === 'backward' ? -1 : 1;

      soundManager.playPoliceSiren();
      setCameraFocusPos(fromPos);
      setMovingToken({
        playerId,
        displayPos: fromPos,
        fromPos,
        stepKey: Date.now(),
        hopDurationMs: Math.round(140 / spd),
        mode: 'police',
      });
      await wait(Math.round(320 / spd));
      if (animSessionRef.current !== sessionId) return false;

      if (steps > 0) {
        let currentPos = fromPos;
        const stepMs = Math.round(Math.max(58, Math.min(95, 1450 / steps)) / spd);
        for (let step = 1; step <= steps; step++) {
          const nextPos = (currentPos + stepDelta + 40) % 40;
          setMovingToken({
            playerId,
            displayPos: nextPos,
            fromPos: currentPos,
            stepKey: Date.now() + step,
            hopDurationMs: stepMs,
            mode: 'police',
          });
          setCameraFocusPos(nextPos);
          setLandingSpaceId(nextPos);
          currentPos = nextPos;
          await wait(stepMs);
          if (animSessionRef.current !== sessionId) return false;
        }
      }

      await wait(Math.round(280 / spd));
      return animSessionRef.current === sessionId;
    },
    [],
  );

  // FIFO synchronized tabletop animation player for online play:
  // Plays every roll (3D dice tumble + pop + camera-following hops + police escort) and card move in order!
  const drainOnlineAnimQueue = useCallback(async () => {
    if (isOnlineAnimatingRef.current) return;
    isOnlineAnimatingRef.current = true;
    const sessionId = ++animSessionRef.current;

    while (onlineAnimQueueRef.current.length > 0) {
      if (animSessionRef.current !== sessionId) return;
      const item = onlineAnimQueueRef.current.shift()!;
      const { action, targetState } = item;
      const spd = speedRef.current;
      const actor = targetState.players.find((p) => p.id === action.playerId);
      const actorName = actor?.name;

      if (action.kind === 'roll') {
        const rollKey = Date.now();
        const isThirdDouble = (action.doublesStreak ?? 0) >= 3;
        const throwVec = pendingOnlineThrowRef.current;
        pendingOnlineThrowRef.current = null;

        setIsAnimatingRoll(true);
        setActiveNotice(null);

        setDiceOverlay({
          values: action.dice,
          phase: 'rolling',
          rollKey,
          throwVector: throwVec,
          doublesStreak: action.doublesStreak,
          rollerName: actorName,
        });
        soundManager.playDiceRoll(spd);
        await wait(Math.round(1150 / spd));
        if (animSessionRef.current !== sessionId) return;

        setDiceOverlay({
          values: action.dice,
          phase: 'settled',
          rollKey,
          throwVector: throwVec,
          doublesStreak: action.doublesStreak,
          rollerName: actorName,
        });
        await wait(Math.round((isThirdDouble ? 1450 : 1100) / spd));
        if (animSessionRef.current !== sessionId) return;

        setDiceOverlay(null);

        if (!action.stayedInJail && action.steps > 0) {
          const ok = await animateTokenPath(
            sessionId,
            action.playerId,
            action.fromPos,
            'forward',
            action.steps,
            { triggerGoPop: action.passedGo, forceHop: true },
          );
          if (!ok) return;

          await wait(Math.round(450 / spd));
          if (animSessionRef.current !== sessionId) return;

          if (action.landedOnDeck) {
            setCameraFocusPos(null);
            setMovingToken(null);
            setFlyingCardDeck(action.landedOnDeck);
            soundManager.playCardFlip();
            await wait(Math.round(480 / spd));
            if (animSessionRef.current !== sessionId) return;
            setFlyingCardDeck(null);
          }
        }

        if (action.sentToJail) {
          const escortStart = action.jailFromPos ?? action.fromPos;
          const ok = await animatePoliceEscort(sessionId, action.playerId, escortStart);
          if (!ok) return;
        }
      } else if (action.kind === 'card') {
        setActiveNotice(null);
        setIsDismissingCard(true);
        soundManager.playCardFlip();
        await wait(Math.round(290 / spd));
        if (animSessionRef.current !== sessionId) return;

        setIsDismissingCard(false);
        setIsAnimatingRoll(true);

        if (action.direction === 'jail') {
          const ok = await animatePoliceEscort(sessionId, action.playerId, action.fromPos);
          if (!ok) return;
        } else if (
          (action.direction === 'forward' || action.direction === 'backward') &&
          action.steps > 0
        ) {
          const ok = await animateTokenPath(
            sessionId,
            action.playerId,
            action.fromPos,
            action.direction,
            action.steps,
            { triggerGoPop: action.passedGo },
          );
          if (!ok) return;

          await wait(Math.round(400 / spd));
          if (animSessionRef.current !== sessionId) return;
        }
      }

      setCameraFocusPos(null);
      setCameraEffect('none');
      setMovingToken(null);
      setIsDismissingCard(false);
      // Commit this step's target state before starting any next queued action
      setDisplayedOnlineState(
        onlineAnimQueueRef.current.length === 0 && pendingOnlineStateRef.current
          ? pendingOnlineStateRef.current
          : targetState,
      );
    }

    setIsAnimatingRoll(false);
    isOnlineAnimatingRef.current = false;
    if (pendingOnlineStateRef.current) {
      setDisplayedOnlineState(pendingOnlineStateRef.current);
    }
  }, [animateTokenPath, animatePoliceEscort]);

  // Buffer incoming online GameState snapshots & synthesize fallback actions if talking to an older Worker
  useEffect(() => {
    if (!isOnlinePlaying || !online.room?.gameState) {
      setDisplayedOnlineState(null);
      lastProcessedOnlineGsRef.current = null;
      pendingOnlineStateRef.current = null;
      onlineAnimQueueRef.current = [];
      lastOnlineActionSeqRef.current = 0;
      lastOnlineRollSeqRef.current = 0;
      isOnlineAnimatingRef.current = false;
      return;
    }

    const incomingGs = online.room.gameState;
    const prevGs = lastProcessedOnlineGsRef.current;
    pendingOnlineStateRef.current = incomingGs;

    if (!prevGs) {
      lastProcessedOnlineGsRef.current = incomingGs;
      lastOnlineActionSeqRef.current = online.room.lastActionBroadcast?.seq ?? 0;
      lastOnlineRollSeqRef.current = online.room.lastRollBroadcast?.seq ?? 0;
      setDisplayedOnlineState(incomingGs);
      return;
    }

    if (prevGs === incomingGs) return;
    lastProcessedOnlineGsRef.current = incomingGs;

    let actionToPlay: OnlineActionBroadcast | null = null;
    const serverAction = online.room.lastActionBroadcast ?? null;
    const legacyRoll = online.room.lastRollBroadcast ?? null;

    if (serverAction && serverAction.seq > lastOnlineActionSeqRef.current) {
      lastOnlineActionSeqRef.current = serverAction.seq;
      if (legacyRoll) lastOnlineRollSeqRef.current = Math.max(lastOnlineRollSeqRef.current, legacyRoll.seq);
      actionToPlay = serverAction;
    } else if (legacyRoll && legacyRoll.seq > lastOnlineRollSeqRef.current) {
      // Fallback for older Worker instances that only emit lastRollBroadcast
      lastOnlineRollSeqRef.current = legacyRoll.seq;
      const prevPlayer = prevGs.players.find((p) => p.id === legacyRoll.playerId);
      const nextPlayer = incomingGs.players.find((p) => p.id === legacyRoll.playerId);
      const fromPos = prevPlayer?.position ?? 0;
      const isDoubles = legacyRoll.dice[0] === legacyRoll.dice[1];
      const doublesStreak = !prevPlayer?.inJail && isDoubles ? (prevPlayer?.doublesCount ?? 0) + 1 : 0;
      const tripleDoublesJail = doublesStreak >= 3;
      const stayedInJail = Boolean(prevPlayer?.inJail && nextPlayer?.inJail);
      const sentToJail = Boolean(!prevPlayer?.inJail && nextPlayer?.inJail);
      const landedOnGoToJail = sentToJail && !tripleDoublesJail;
      const moved = !stayedInJail && !tripleDoublesJail && incomingGs.phase !== 'DEBT';
      const steps = moved ? legacyRoll.dice[0] + legacyRoll.dice[1] : 0;
      const toPos = landedOnGoToJail ? 30 : (nextPlayer?.position ?? fromPos);
      const landedSpace = ZAMBIA_BOARD[toPos];
      actionToPlay = {
        seq: legacyRoll.seq,
        kind: 'roll',
        playerId: legacyRoll.playerId,
        dice: legacyRoll.dice,
        fromPos,
        toPos,
        steps,
        passedGo: moved && fromPos + steps >= 40,
        stayedInJail,
        sentToJail,
        doublesStreak,
        jailFromPos: tripleDoublesJail ? fromPos : landedOnGoToJail ? 30 : null,
        landedOnDeck:
          moved && (landedSpace?.type === 'chance' || landedSpace?.type === 'chest')
            ? landedSpace.type
            : null,
      };
    } else if (prevGs.phase === 'ROLL' && incomingGs.hasRolledThisTurn && incomingGs.phase !== 'ROLL') {
      // Pure state-diff fallback if a roll happened without broadcast metadata
      const prevPlayer = prevGs.players[prevGs.currentPlayerIndex];
      const nextPlayer = incomingGs.players.find((p) => p.id === prevPlayer.id);
      const dice = incomingGs.lastDice;
      const fromPos = prevPlayer.position;
      const isDoubles = dice[0] === dice[1];
      const doublesStreak = !prevPlayer.inJail && isDoubles ? prevPlayer.doublesCount + 1 : 0;
      const tripleDoublesJail = doublesStreak >= 3;
      const stayedInJail = Boolean(prevPlayer.inJail && nextPlayer?.inJail);
      const sentToJail = Boolean(!prevPlayer.inJail && nextPlayer?.inJail);
      const landedOnGoToJail = sentToJail && !tripleDoublesJail;
      const moved = !stayedInJail && !tripleDoublesJail && incomingGs.phase !== 'DEBT';
      const steps = moved ? dice[0] + dice[1] : 0;
      const toPos = landedOnGoToJail ? 30 : (nextPlayer?.position ?? fromPos);
      const landedSpace = ZAMBIA_BOARD[toPos];
      actionToPlay = {
        seq: ++lastOnlineActionSeqRef.current,
        kind: 'roll',
        playerId: prevPlayer.id,
        dice,
        fromPos,
        toPos,
        steps,
        passedGo: moved && fromPos + steps >= 40,
        stayedInJail,
        sentToJail,
        doublesStreak,
        jailFromPos: tripleDoublesJail ? fromPos : landedOnGoToJail ? 30 : null,
        landedOnDeck:
          moved && (landedSpace?.type === 'chance' || landedSpace?.type === 'chest')
            ? landedSpace.type
            : null,
      };
    } else if (prevGs.phase === 'ACTION_CARD' && prevGs.activeCard && incomingGs.phase !== 'ACTION_CARD') {
      // Pure state-diff fallback for card resolutions
      const prevPlayer = prevGs.players[prevGs.currentPlayerIndex];
      const plan = getCardMovePlan(prevPlayer.position, prevGs.activeCard);
      actionToPlay = {
        seq: ++lastOnlineActionSeqRef.current,
        kind: 'card',
        playerId: prevPlayer.id,
        cardId: prevGs.activeCard.id,
        fromPos: prevPlayer.position,
        toPos: plan?.toPos ?? prevPlayer.position,
        direction: plan?.direction ?? 'none',
        steps: plan?.steps ?? 0,
        passedGo: plan?.passesGo ?? false,
      };
    }

    if (actionToPlay) {
      onlineAnimQueueRef.current.push({ action: actionToPlay, targetState: incomingGs });
      void drainOnlineAnimQueue();
      return;
    }

    if (!isOnlineAnimatingRef.current) {
      setDisplayedOnlineState(incomingGs);
    }
  }, [isOnlinePlaying, online.room, drainOnlineAnimQueue]);

  // Track unread chat messages & auto-scroll visible chat views (Online + Offline Bot games)
  const hasOfflineBots = !isOnlinePlaying && Boolean(gameState?.players.some((p) => p.isBot));
  const isChatEnabled = isOnlinePlaying || hasOfflineBots;
  const chatMessages: ChatMessage[] = isOnlinePlaying
    ? (online.room?.chat ?? [])
    : (localGameState?.chat ?? []);
  const chatCount = chatMessages.length;

  useEffect(() => {
    if (isChatEnabled && (isDesktop || showChatPopup)) {
      setLastSeenChatCount(chatCount);
    }
  }, [isChatEnabled, isDesktop, showChatPopup, chatCount]);

  useEffect(() => {
    if (!isChatEnabled) return;
    if (isDesktop) {
      desktopChatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
    if (showChatPopup) {
      popupChatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [chatCount, isChatEnabled, isDesktop, showChatPopup]);

  const unreadChatCount = isChatEnabled ? Math.max(0, chatCount - lastSeenChatCount) : 0;

  const clearPendingBotChat = useCallback(() => {
    for (const id of botChatTimersRef.current) {
      window.clearTimeout(id);
    }
    botChatTimersRef.current = [];
  }, []);

  const scheduleOfflineBotMessages = useCallback(
    (messages: ChatMessage[], firstDelayMs = 360, gapMs = 950) => {
      if (messages.length === 0) return;
      const spd = speedRef.current;
      messages.forEach((msg, index) => {
        const delay = Math.round((firstDelayMs + index * gapMs) / spd);
        const timerId = window.setTimeout(() => {
          botChatTimersRef.current = botChatTimersRef.current.filter((t) => t !== timerId);
          setGameState((prev) => {
            if (!prev) return prev;
            const nextChat = [...(prev.chat ?? []), msg].slice(-100);
            return { ...prev, chat: nextChat };
          });
        }, delay);
        botChatTimersRef.current.push(timerId);
      });
    },
    [],
  );

  // Clear pending bot chat timers on unmount or when muting bots
  useEffect(() => {
    if (botsMuted) {
      clearPendingBotChat();
    }
  }, [botsMuted, clearPendingBotChat]);

  useEffect(() => {
    return () => clearPendingBotChat();
  }, [clearPendingBotChat]);

  // High-energy offline bot chatter driven by game state transitions
  useEffect(() => {
    if (isOnlinePlaying || !localGameState) {
      prevLocalStateForChatRef.current = null;
      return;
    }
    const prev = prevLocalStateForChatRef.current;
    prevLocalStateForChatRef.current = localGameState;

    if (botsMuted || !localGameState.players.some((p) => p.isBot)) return;

    const recentTexts = (localGameState.chat ?? []).slice(-28).map((m) => m.text);
    const prevForDiff = prev && prev.id === localGameState.id ? prev : null;
    const generated = generateBotChatterForTransition(prevForDiff, localGameState, recentTexts);
    if (generated.length > 0) {
      scheduleOfflineBotMessages(generated, prevForDiff ? 320 : 450, 950);
    }
  }, [isOnlinePlaying, localGameState, botsMuted, scheduleOfflineBotMessages]);

  useEffect(() => {
    speedRef.current = speedMultiplier;
  }, [speedMultiplier]);

  // Track browser fullscreen state
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    soundManager.playUiTick();
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        const orient = screen.orientation as ScreenOrientation & {
          lock?: (orientation: string) => Promise<void>;
        };
        if (orient?.lock) {
          await orient.lock('landscape').catch(() => {});
        }
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen or orientation lock not supported on this browser (e.g., iOS Safari)
    }
  };

  // Auto-save local game state (online games persist in Cloudflare Durable Objects SQLite)
  useEffect(() => {
    if (localGameState && !isOnlinePlaying) {
      saveGameState(localGameState);
      setHasSavedGame(true);
    }
  }, [localGameState, isOnlinePlaying]);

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

  // Play distinct organic acoustic foley & trigger 3D Jail camera swoop on engine events
  useEffect(() => {
    if (!gameState?.lastEvent) return;
    const ev = gameState.lastEvent.type;
    if (ev === 'roll') return;

    if (ev === 'jail') {
      setCameraFocusPos(10);
      setCameraEffect('jail');
      const timer = window.setTimeout(() => {
        setCameraFocusPos(null);
        setCameraEffect('none');
      }, Math.round(740 / speedRef.current));
      soundManager.play('jail');
      return () => window.clearTimeout(timer);
    }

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

  // Show non-blocking Tabletop Event Slip over board center (~3.2s at 1x so it's unhurried & readable)
  useEffect(() => {
    const notice = gameState?.lastNotice;
    if (!notice || notice.seq === lastNoticeSeqRef.current) return;
    lastNoticeSeqRef.current = notice.seq;
    setActiveNotice(notice);

    const holdMs = Math.round(3200 / speedRef.current);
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
   *  2. Post-roll 1.38x face-on dice pop (~1.10s at 1x, "Double" only on doubles)
   *  3. Crisp native-resolution 1.0x zoom & 6° tilt onto starting space, then weighted 340ms hops
   *  4. Quiet +K2,000 GO slip when crossing Space 0
   *  5. Firm landing beat (~0.56s) -> smooth zoom back to full board -> commit state
   */
  const executeAnimatedRoll = useCallback(
    async (snapshot: GameState, throwVector?: DiceThrowVector | null) => {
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
      const doublesStreak = !player.inJail && isDoubles ? player.doublesCount + 1 : 0;
      const tripleDoublesJail = doublesStreak >= 3;
      const rollKey = Date.now();

      // 1. Physics 3D dice toss & impact-synced wooden clatter (~1.2s)
      setDiceOverlay({
        values: [d1, d2],
        phase: 'rolling',
        rollKey,
        throwVector: throwVector ?? null,
        doublesStreak,
        rollerName: player.isBot ? player.name : undefined,
      });
      soundManager.playDiceRoll(spd);
      await wait(Math.round(1200 / spd));
      if (animSessionRef.current !== sessionId) return;

      // 2. Pop face-on & hold (~1.1s normally, ~1.45s on Third Double -> Jail so callout is unmistakable)
      setDiceOverlay({
        values: [d1, d2],
        phase: 'settled',
        rollKey,
        throwVector: throwVector ?? null,
        doublesStreak,
        rollerName: player.isBot ? player.name : undefined,
      });
      await wait(Math.round((tripleDoublesJail ? 1450 : 1100) / spd));
      if (animSessionRef.current !== sessionId) return;

      setDiceOverlay(null);

    const staysInJail = player.inJail && !isDoubles && player.jailTurns < 2;
    const forcedJailCantAfford =
      player.inJail && !isDoubles && player.jailTurns >= 2 && player.cash < JAIL_BAIL;

    if (tripleDoublesJail) {
      const ok = await animatePoliceEscort(sessionId, player.id, player.position);
      if (!ok) return;
    } else if (!staysInJail && !forcedJailCantAfford) {
      // 3. Crisp zoom-in + 6° tilt & unhurried weighted 340ms hops
      const ok = await animateTokenPath(
        sessionId,
        player.id,
        player.position,
        'forward',
        total,
        { triggerGoPop: true, forceHop: true },
      );
      if (!ok) return;

      const finalPos = (player.position + total) % 40;

      // 4. Readable landing beat while zoomed in
      await wait(Math.round(520 / spd));
      if (animSessionRef.current !== sessionId) return;

      // 4b. Landing on Go to Jail -> Police cruiser glides them around the perimeter to Space 10!
      const landedSpace = ZAMBIA_BOARD[finalPos];
      if (landedSpace.type === 'gotojail') {
        const escortOk = await animatePoliceEscort(sessionId, player.id, finalPos);
        if (!escortOk) return;
      } else if (landedSpace.type === 'chance' || landedSpace.type === 'chest') {
        // 4c. If landing on Chance or Community Chest, lift & flip a 3D card right off its deck!
        setCameraFocusPos(null);
        setMovingToken(null);
        setFlyingCardDeck(landedSpace.type);
        soundManager.playCardFlip();
        await wait(Math.round(480 / spd));
        if (animSessionRef.current !== sessionId) return;
        setFlyingCardDeck(null);
      }
    }

    // 5. Smoothly zoom back out to full tabletop overview & commit rolled state
    setCameraFocusPos(null);
    setCameraEffect('none');
    setMovingToken(null);
    setIsAnimatingRoll(false);
    setGameState((prev) => (prev ? rollDiceAndMove(prev, [d1, d2]) : prev));
  }, [animateTokenPath, animatePoliceEscort]);

  /**
   * Unhurried Chance / Community Chest Card Resolution Choreography:
   *  1. Card smoothly dismisses downward first (zero animations while card is still up)
   *  2. Movement cards hop (<= 5 spaces) or smoothly glide around the perimeter (>= 6 spaces),
   *     always moving forward on advances and visibly paying GO when crossing Space 0;
   *     Jail cards dispatch the police cruiser around the perimeter to Space 10.
   *  3. Commit resolved state so landing modals, notices, and cash deltas appear cleanly after arrival
   */
  const executeAnimatedCardResolve = useCallback(
    async (snapshot: GameState) => {
      if (snapshot.phase !== 'ACTION_CARD' || !snapshot.activeCard) return;
      const player = snapshot.players[snapshot.currentPlayerIndex];
      if (!player || player.bankrupt) return;

      const sessionId = ++animSessionRef.current;
      const spd = speedRef.current;
      const card = snapshot.activeCard;

      setActiveNotice(null);
      setIsDismissingCard(true);
      soundManager.playCardFlip();
      await wait(Math.round(290 / spd));
      if (animSessionRef.current !== sessionId) return;

      setIsDismissingCard(false);
      setIsAnimatingRoll(true);

      const plan = getCardMovePlan(player.position, card);
      if (plan && plan.direction === 'jail') {
        const ok = await animatePoliceEscort(sessionId, player.id, plan.fromPos);
        if (!ok) return;
      } else if (
        plan &&
        (plan.direction === 'forward' || plan.direction === 'backward') &&
        plan.steps > 0
      ) {
        const ok = await animateTokenPath(
          sessionId,
          player.id,
          plan.fromPos,
          plan.direction,
          plan.steps,
          { triggerGoPop: plan.passesGo },
        );
        if (!ok) return;

        await wait(Math.round(420 / spd));
        if (animSessionRef.current !== sessionId) return;

        // If moving back 3 spaces landed on Community Chest (e.g. Space 36 -> Space 33), flip next card!
        const landedSpace = ZAMBIA_BOARD[plan.toPos];
        if (landedSpace.type === 'chance' || landedSpace.type === 'chest') {
          setCameraFocusPos(null);
          setMovingToken(null);
          setFlyingCardDeck(landedSpace.type);
          soundManager.playCardFlip();
          await wait(Math.round(480 / spd));
          if (animSessionRef.current !== sessionId) return;
          setFlyingCardDeck(null);
        }
      }

      setCameraFocusPos(null);
      setCameraEffect('none');
      setMovingToken(null);
      setIsAnimatingRoll(false);
      setGameState((prev) => (prev ? resolveActiveCard(prev) : prev));
    },
    [animateTokenPath, animatePoliceEscort],
  );

  // Autonomous bot loop (local games only — online bots run authoritatively on Cloudflare DO alarms)
  useEffect(() => {
    if (
      isOnlinePlaying ||
      !gameState ||
      gameState.phase === 'GAME_OVER' ||
      isAnimatingRoll ||
      activeNotice ||
      gameState.pendingTrade
    ) {
      return;
    }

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
      gameState.phase === 'ACTION_CARD'
        ? 2800
        : gameState.phase === 'ROLL' || gameState.phase === 'BUY_OR_AUCTION'
          ? 2200
          : gameState.phase === 'AUCTION'
            ? 1200
            : 1800;

    const timer = window.setTimeout(() => {
      if (currentPlayer.isBot && gameState.phase === 'ROLL') {
        if (currentPlayer.inJail) {
          const jailMove = shouldBotLeaveJail(gameState, currentPlayer);
          if (jailMove === 'card') {
            setGameState((prev) => (prev ? useJailCard(prev) : prev));
            return;
          }
          if (jailMove === 'bail') {
            setGameState((prev) => (prev ? payJailBail(prev) : prev));
            return;
          }
        }
        void executeAnimatedRoll(gameState);
        return;
      }

      if (currentPlayer.isBot && gameState.phase === 'ACTION_CARD' && gameState.activeCard) {
        void executeAnimatedCardResolve(gameState);
        return;
      }

      setGameState((prev) => {
        if (!prev) return prev;
        const next = runBotStep(prev);
        return next ?? prev;
      });
    }, Math.round(baseDelay / spd));

    return () => window.clearTimeout(timer);
  }, [gameState, isAnimatingRoll, activeNotice, executeAnimatedRoll, executeAnimatedCardResolve]);

  const cancelAnimations = () => {
    animSessionRef.current += 1;
    isOnlineAnimatingRef.current = false;
    onlineAnimQueueRef.current = [];
    pendingOnlineThrowRef.current = null;
    setIsAnimatingRoll(false);
    setIsDismissingCard(false);
    setDiceOverlay(null);
    setMovingToken(null);
    setCameraFocusPos(null);
    setCameraEffect('none');
    setFlyingCardDeck(null);
    setLandingSpaceId(null);
    setActiveNotice(null);
    setPassGoPopKey(null);
  };

  const triggerBuildCameraSwoop = (spaceId: number) => {
    if (isAnimatingRoll) return;
    setCameraFocusPos(spaceId);
    setCameraEffect('build');
    setLandingSpaceId(spaceId);
    window.setTimeout(() => {
      setCameraFocusPos((cur) => (cur === spaceId ? null : cur));
      setCameraEffect((cur) => (cur === 'build' ? 'none' : cur));
    }, Math.round(680 / speedRef.current));
  };

  const handleBuildHouse = (spaceId: number) => {
    if (isOnlinePlaying) {
      online.send({ type: 'BUILD_HOUSE', spaceId });
      triggerBuildCameraSwoop(spaceId);
      return;
    }
    setGameState((prev) => {
      if (!prev) return prev;
      const active = prev.players[prev.currentPlayerIndex];
      const next = buildHouse(prev, active.id, spaceId);
      if (next !== prev) {
        triggerBuildCameraSwoop(spaceId);
      }
      return next;
    });
  };

  const handleSellHouse = (spaceId: number) => {
    if (isOnlinePlaying) {
      online.send({ type: 'SELL_HOUSE', spaceId });
      return;
    }
    setGameState((prev) => {
      if (!prev) return prev;
      const active = prev.players[prev.currentPlayerIndex];
      return sellHouse(prev, active.id, spaceId);
    });
  };

  const handleMortgage = (spaceId: number) => {
    if (isOnlinePlaying) {
      online.send({ type: 'MORTGAGE', spaceId });
      return;
    }
    setGameState((prev) => {
      if (!prev) return prev;
      const active = prev.players[prev.currentPlayerIndex];
      return mortgageProperty(prev, active.id, spaceId);
    });
  };

  const handleUnmortgage = (spaceId: number) => {
    if (isOnlinePlaying) {
      online.send({ type: 'UNMORTGAGE', spaceId });
      return;
    }
    setGameState((prev) => {
      if (!prev) return prev;
      const active = prev.players[prev.currentPlayerIndex];
      return unmortgageProperty(prev, active.id, spaceId);
    });
  };

  const handlePayBail = () => {
    if (isOnlinePlaying) {
      online.send({ type: 'PAY_BAIL' });
      return;
    }
    setGameState((prev) => (prev ? payJailBail(prev) : prev));
  };

  const handleUseJailCard = () => {
    if (isOnlinePlaying) {
      online.send({ type: 'USE_JAIL_CARD' });
      return;
    }
    setGameState((prev) => (prev ? useJailCard(prev) : prev));
  };

  const handleEndTurn = () => {
    soundManager.playUiTick();
    if (isOnlinePlaying) {
      online.send({ type: 'END_TURN' });
      return;
    }
    setGameState((prev) => (prev ? endTurn(prev) : prev));
  };

  const handleSendChat = (text: string, isReaction = false) => {
    const clean = text.trim();
    if (!clean) return;
    if (isOnlinePlaying) {
      soundManager.playUiTick();
      online.send({ type: 'CHAT', text: clean, isReaction });
      if (!isReaction) setChatDraft('');
      return;
    }
    if (!hasOfflineBots || !localGameState) return;
    soundManager.playUiTick();
    if (!isReaction) setChatDraft('');

    const humans = localGameState.players.filter((p) => !p.isBot);
    const active = localGameState.players[localGameState.currentPlayerIndex];
    const humanSpeaker =
      (active && !active.isBot ? active : null) ??
      humans.find((p) => !p.bankrupt) ??
      humans[0] ??
      null;

    const senderName = humanSpeaker ? humanSpeaker.name : 'Spectator';
    const senderColor = humanSpeaker ? humanSpeaker.token.color : '#d98a4e';
    const userMsg = makeChatMessage(senderName, senderColor, clean, isReaction);

    setGameState((prev) => {
      if (!prev) return prev;
      return { ...prev, chat: [...(prev.chat ?? []), userMsg].slice(-100) };
    });

    if (!botsMuted) {
      const recentTexts = [...(localGameState.chat ?? []).slice(-25).map((m) => m.text), clean];
      const replies = generateBotRepliesToUser(
        localGameState,
        senderName,
        clean,
        isReaction,
        recentTexts,
      );
      if (replies.length > 0) {
        scheduleOfflineBotMessages(replies, 650, 950);
      }
    }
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

  const handleDrumVolumeChange = (vol: number) => {
    setDrumVolume(vol);
    soundManager.setDrumVolume(vol);
    if (vol > 0 && !drumsEnabled) {
      setDrumsEnabled(true);
      soundManager.setDrumsEnabled(true);
    }
  };

  const toggleViewMode = () => {
    soundManager.playUiTick();
    setViewMode((prev) => {
      const next: BoardViewMode = prev === '3d' ? 'flat' : '3d';
      try {
        window.localStorage.setItem(VIEW_MODE_KEY, next);
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const handleStartGame = (configs: PlayerSetupConfig[], rules: HouseRules) => {
    cancelAnimations();
    clearPendingBotChat();
    soundManager.unlock();
    prevCashRef.current = {};
    lastNoticeSeqRef.current = 0;
    prevLocalStateForChatRef.current = null;
    setLastSeenChatCount(0);
    setGameState(createInitialGameState(configs, rules));
  };

  const handleResumeGame = () => {
    cancelAnimations();
    clearPendingBotChat();
    soundManager.unlock();
    const saved = loadGameState();
    if (saved) {
      const migratedWithTokens: GameState = {
        ...saved,
        players: saved.players.map((p, idx) => {
          const fresh =
            ZAMBIA_TOKENS.find((t) => t.id === p.token.id) ??
            ZAMBIA_TOKENS[idx % ZAMBIA_TOKENS.length];
          return { ...p, token: fresh };
        }),
      };
      const migrated = ensureBotPersonalities(migratedWithTokens);
      prevCashRef.current = Object.fromEntries(migrated.players.map((p) => [p.id, p.cash]));
      lastNoticeSeqRef.current = migrated.lastNotice?.seq ?? 0;
      prevLocalStateForChatRef.current = migrated;
      setLastSeenChatCount(migrated.chat?.length ?? 0);
      setGameState(migrated);
    }
  };

  const handleNewGame = () => {
    cancelAnimations();
    clearPendingBotChat();
    clearSavedGameState();
    setHasSavedGame(false);
    setGameState(null);
    prevLocalStateForChatRef.current = null;
    setLastSeenChatCount(0);
    setShowChatPopup(false);
    setSelectedSpaceId(null);
    setShowProperties(false);
    setBoardBuildMode('none');
    setIsPickingTradePartner(false);
    setTradePartnerId(null);
    setShowSettings(false);
    setShowLogDrawer(false);
  };

  const handleToggleTradePicker = () => {
    soundManager.playUiTick();
    setBoardBuildMode('none');
    setIsPickingTradePartner((cur) => !cur);
    setTradePartnerId(null);
  };

  const handleToggleBuildMode = (mode: 'build' | 'sell') => {
    soundManager.playUiTick();
    setIsPickingTradePartner(false);
    setTradePartnerId(null);
    setBoardBuildMode((cur) => (cur === mode ? 'none' : mode));
  };

  const handlePickTradePartner = (partnerId: string) => {
    soundManager.playCardFlip();
    setIsPickingTradePartner(false);
    setTradePartnerId(partnerId);
  };

  useEffect(() => {
    if (!isPickingTradePartner && boardBuildMode === 'none') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsPickingTradePartner(false);
        setBoardBuildMode('none');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isPickingTradePartner, boardBuildMode]);

  useEffect(() => {
    setIsPickingTradePartner(false);
    setTradePartnerId(null);
    setBoardBuildMode('none');
  }, [gameState?.currentPlayerIndex, gameState?.phase]);

  const handleHumanRoll = (throwVector?: DiceThrowVector) => {
    soundManager.unlock();
    setIsPickingTradePartner(false);
    setBoardBuildMode('none');
    if (!gameState || gameState.phase !== 'ROLL' || isAnimatingRoll) return;
    if (isOnlinePlaying) {
      pendingOnlineThrowRef.current = throwVector ?? null;
      online.send({ type: 'ROLL' });
      return;
    }
    void executeAnimatedRoll(gameState, throwVector ?? null);
  };

  if (isOnlineLobby && online.room) {
    return (
      <div className="h-dvh w-screen overflow-y-auto thin-scroll">
        <OnlineLobby
          room={online.room}
          connectionState={online.connectionState}
          error={online.error}
          onChangeNickname={online.setNickname}
          onSend={online.send}
          onLeave={online.leaveRoom}
        />
      </div>
    );
  }

  if (!gameState) {
    return (
      <div className="h-dvh w-screen overflow-y-auto thin-scroll">
        <SetupScreen
          hasSavedGame={hasSavedGame}
          onResumeGame={handleResumeGame}
          onStartGame={handleStartGame}
          onlineNickname={online.nickname}
          onChangeOnlineNickname={online.setNickname}
          publicRooms={online.publicRooms}
          loadingPublicRooms={online.loadingPublicRooms}
          onlineError={online.error}
          onRefreshPublicRooms={() => void online.refreshPublicRooms()}
          onCreateOnlineRoom={(vis, r) => void online.createRoom(vis, r)}
          onJoinOnlineRoom={(code) => void online.joinRoom(code)}
        />
      </div>
    );
  }

  const currentPlayer = gameState.players[gameState.currentPlayerIndex];
  const localPlayerId = isOnlinePlaying ? online.room?.yourPlayerId ?? null : null;
  const isHumanTurn = isOnlinePlaying
    ? Boolean(localPlayerId && currentPlayer.id === localPlayerId && !currentPlayer.bankrupt)
    : !currentPlayer.isBot && !currentPlayer.bankrupt;
  const canOpenSideTools = isHumanTurn && !isAnimatingRoll && gameState.phase !== 'AUCTION';
  const latestLog = gameState.logs[0];

  const disconnectedSeatByPlayerId = new Set(
    (online.room?.seats ?? [])
      .filter((s) => !s.isBot && !s.connected && s.playerId)
      .map((s) => s.playerId!),
  );

  const ALL_COLOR_GROUPS: ColorGroup[] = [
    'brown',
    'lightblue',
    'pink',
    'orange',
    'red',
    'yellow',
    'green',
    'darkblue',
  ];
  const ownsAnyColorSet =
    isHumanTurn && ALL_COLOR_GROUPS.some((g) => hasFullColorSet(gameState, currentPlayer.id, g));
  const buildableSpaceIds = isHumanTurn
    ? ZAMBIA_BOARD.filter((s) => canBuildHouse(gameState, currentPlayer.id, s.id)).map((s) => s.id)
    : [];
  const sellableSpaceIds = isHumanTurn
    ? ZAMBIA_BOARD.filter((s) => canSellHouse(gameState, currentPlayer.id, s.id)).map((s) => s.id)
    : [];
  const activeBoardBuildMode =
    boardBuildMode === 'build' && buildableSpaceIds.length > 0
      ? 'build'
      : boardBuildMode === 'sell' && sellableSpaceIds.length > 0
        ? 'sell'
        : 'none';
  const highlightedBoardSpaceIds =
    activeBoardBuildMode === 'build'
      ? buildableSpaceIds
      : activeBoardBuildMode === 'sell'
        ? sellableSpaceIds
        : [];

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

  const showRotateOverlay = isPhonePortrait && !dismissRotatePrompt;

  return (
    <div className="h-dvh w-screen overflow-hidden mukwa-table-bg relative flex flex-col landscape:flex-row items-center justify-between">
      {/* ================= PORTRAIT TOP BAR (Compact fallback when portrait bypassed) ================= */}
      <div className="flex landscape:hidden flex-col w-full px-2 pt-1.5 pb-0.5 gap-1 z-20 shrink-0">
        <div className="flex items-center justify-between gap-1">
          <div className="flex items-center gap-1 shrink-0">
            <button
              onClick={() => {
                soundManager.playUiTick();
                setShowSettings(true);
              }}
              className="w-8 h-8 rounded-lg bg-[#241912] border border-[#f5efe6]/12 text-[#e8d9c8] flex items-center justify-center cursor-pointer active:scale-95 transition-colors"
              aria-label="Settings"
              title="Settings"
            >
              <Settings className="w-4 h-4" strokeWidth={1.6} />
            </button>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto thin-scroll py-0.5 flex-1">
            {gameState.players.map((p, idx) => {
              const selectable = isPickingTradePartner && !p.bankrupt && p.id !== currentPlayer.id;
              return (
                <PlayerHudCard
                  key={p.id}
                  player={p}
                  state={gameState}
                  isActive={idx === gameState.currentPlayerIndex}
                  cashDelta={cashDeltas[p.id]?.amount}
                  compact
                  isOffline={disconnectedSeatByPlayerId.has(p.id)}
                  tradeSelectable={selectable}
                  tradePickingActive={isPickingTradePartner}
                  onSelectForTrade={handlePickTradePartner}
                />
              );
            })}
          </div>

          {isChatEnabled && (
            <button
              onClick={() => {
                soundManager.playUiTick();
                setShowChatPopup(true);
              }}
              className="relative w-8 h-8 rounded-lg bg-[#241912] border border-[#c87d44]/40 text-[#f2cfa0] flex items-center justify-center shrink-0 cursor-pointer"
              aria-label="Open Table Chat"
              title="Table Chat"
            >
              <MessageCircle className="w-4 h-4" strokeWidth={1.7} />
              {unreadChatCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[15px] h-[15px] px-1 rounded-full bg-[#d98a4e] text-[#170f0a] font-mono-num text-[9px] font-bold flex items-center justify-center">
                  {unreadChatCount > 9 ? '9+' : unreadChatCount}
                </span>
              )}
            </button>
          )}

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
            className="w-full flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[#1b120d]/90 border border-[#f5efe6]/8 text-left cursor-pointer"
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

      {/* ================= LANDSCAPE LEFT RAIL (Adaptive: Slim for Phones, Spacious for Desktop) ================= */}
      <div
        className={`hidden landscape:flex flex-col justify-between items-stretch h-full z-20 shrink-0 safe-pad-left ${
          isPhoneLandscape
            ? 'w-[154px] py-2 pr-1 gap-1.5'
            : 'w-[184px] py-3.5 pl-3.5 pr-1.5 gap-2'
        }`}
      >
        <div className={isPhoneLandscape ? 'space-y-1.5' : 'space-y-2'}>
          {/* Unified Utility Row: Settings (plus Maximize on PC/Desktop only) */}
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => {
                soundManager.playUiTick();
                setShowSettings(true);
              }}
              className={`${
                isPhoneLandscape ? 'h-7 px-2.5 text-[11px]' : 'flex-1 h-8.5 px-3 text-xs'
              } rounded-lg bg-[#241912] hover:bg-[#302218] border border-[#f5efe6]/12 text-[#e8d9c8] flex items-center justify-center gap-1.5 cursor-pointer transition-colors`}
              title="Settings"
              aria-label="Settings"
            >
              <Settings className={isPhoneLandscape ? 'w-3.5 h-3.5' : 'w-4 h-4'} strokeWidth={1.6} />
              <span className="font-medium">Settings</span>
            </button>

            {isDesktop && (
              <button
                onClick={toggleFullscreen}
                className="w-8.5 h-8.5 shrink-0 rounded-lg bg-[#241912] hover:bg-[#302218] border border-[#f5efe6]/12 text-[#e8d9c8] flex items-center justify-center cursor-pointer transition-colors"
                title={isFullscreen ? 'Exit fullscreen' : 'Maximize tabletop'}
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Maximize tabletop'}
              >
                {isFullscreen ? (
                  <Minimize2 className="w-4 h-4" strokeWidth={1.6} />
                ) : (
                  <Maximize2 className="w-4 h-4" strokeWidth={1.6} />
                )}
              </button>
            )}

            {!isDesktop && isChatEnabled && (
              <button
                onClick={() => {
                  soundManager.playUiTick();
                  setShowChatPopup(true);
                }}
                className="relative flex-1 h-7 px-2 rounded-lg bg-[#241912] hover:bg-[#302218] border border-[#c87d44]/40 text-[#f2cfa0] flex items-center justify-center gap-1 text-[11px] font-medium cursor-pointer transition-colors"
                title="Open table chat"
                aria-label="Open table chat"
              >
                <MessageCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.7} />
                <span>Chat</span>
                {unreadChatCount > 0 && (
                  <span className="min-w-[14px] h-[14px] px-1 rounded-full bg-[#d98a4e] text-[#170f0a] font-mono-num text-[9px] font-bold flex items-center justify-center">
                    {unreadChatCount > 9 ? '9+' : unreadChatCount}
                  </span>
                )}
              </button>
            )}
          </div>

          {/* Tabletop Actions — always full-width stacked so labels never truncate */}
          <div className={isPhoneLandscape ? 'space-y-1' : 'pt-1 space-y-1.5'}>
            <button
              onClick={handleToggleTradePicker}
              disabled={!canOpenSideTools || gameState.phase === 'DEBT'}
              className={`w-full flex items-center justify-start ${
                isPhoneLandscape ? 'gap-2 px-2.5 py-1.5 text-[11px]' : 'gap-2.5 px-3 py-2 text-xs'
              } ${
                isPickingTradePartner
                  ? 'bg-[#362417] border-[#d98a4e] text-[#faf4ea]'
                  : 'bg-[#241912] hover:bg-[#302218] border-[#f5efe6]/10 text-[#f5efe6]'
              } disabled:opacity-40 rounded-lg border cursor-pointer transition-colors`}
            >
              <Handshake className="w-3.5 h-3.5 text-[#d98a4e] shrink-0" strokeWidth={1.6} />
              <span className="font-medium">
                {isPickingTradePartner ? 'Cancel trade' : 'Trade'}
              </span>
            </button>

            {/* Deeds + attached Build / Sell House options when player owns a color set */}
            <div className="rounded-lg bg-[#241912] border border-[#f5efe6]/10 overflow-hidden">
              <button
                onClick={() => {
                  soundManager.playUiTick();
                  setBoardBuildMode('none');
                  setShowProperties(true);
                }}
                disabled={!canOpenSideTools}
                className={`w-full flex items-center justify-start ${
                  isPhoneLandscape ? 'gap-2 px-2.5 py-1.5 text-[11px]' : 'gap-2.5 px-3 py-2 text-xs'
                } hover:bg-[#302218] disabled:opacity-40 text-[#f5efe6] cursor-pointer transition-colors`}
              >
                <Landmark className="w-3.5 h-3.5 text-[#d98a4e] shrink-0" strokeWidth={1.6} />
                <span className="font-medium">Deeds</span>
              </button>

              {ownsAnyColorSet && canOpenSideTools && (
                <div className="border-t border-[#f5efe6]/8 bg-[#1a120d] p-1 space-y-1">
                  <button
                    type="button"
                    onClick={() => handleToggleBuildMode('build')}
                    disabled={buildableSpaceIds.length === 0}
                    className={`w-full flex items-center justify-start ${
                      isPhoneLandscape ? 'gap-1.5 px-2 py-1 text-[10.5px]' : 'gap-2 px-2.5 py-1.5 text-[11.5px]'
                    } rounded-md font-medium cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors ${
                      activeBoardBuildMode === 'build'
                        ? 'bg-[#1f6e46] text-[#faf4ea]'
                        : 'text-[#d9e8de] hover:bg-[#24362b]'
                    }`}
                  >
                    <Home className="w-3 h-3 shrink-0" strokeWidth={1.8} />
                    <span>{activeBoardBuildMode === 'build' ? 'Done building' : 'Build house'}</span>
                  </button>

                  {sellableSpaceIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleToggleBuildMode('sell')}
                      className={`w-full flex items-center justify-start ${
                        isPhoneLandscape ? 'gap-1.5 px-2 py-1 text-[10.5px]' : 'gap-2 px-2.5 py-1.5 text-[11.5px]'
                      } rounded-md font-medium cursor-pointer transition-colors ${
                        activeBoardBuildMode === 'sell'
                          ? 'bg-[#942622] text-[#faf4ea]'
                          : 'text-[#ebd0cd] hover:bg-[#381d1a]'
                      }`}
                    >
                      <Home className="w-3 h-3 shrink-0" strokeWidth={1.8} />
                      <span>{activeBoardBuildMode === 'sell' ? 'Done selling' : 'Sell house'}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Phone-Landscape Compact Latest Event Box (replaces top ticker so board fills ~88dvh!) */}
          {isPhoneLandscape && latestLog && (
            <button
              type="button"
              onClick={() => {
                soundManager.playUiTick();
                setShowLogDrawer(true);
              }}
              className="w-full text-left px-2 py-1.5 rounded-lg bg-[#1b120d]/90 border border-[#f5efe6]/10 cursor-pointer"
              title="Open match log"
            >
              <div className="flex items-center gap-1 mb-0.5">
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: tickerDotColor }}
                />
                <span className="font-mono-num text-[9px] text-[#9c8c7c]">Turn {latestLog.turn}</span>
              </div>
              <p className="text-[10px] text-[#dfd1c1] leading-snug line-clamp-2">
                {latestLog.text}
              </p>
            </button>
          )}
        </div>

        {/* Always-Visible Tabletop Chat Box on Desktop (Online + Offline Bot Games) */}
        {isDesktop && isChatEnabled && (
          <div className="flex-1 min-h-0 flex flex-col rounded-xl bg-[#18100b]/92 border border-[#f5efe6]/10 overflow-hidden my-0.5">
            <div className="px-2.5 py-1.5 border-b border-[#f5efe6]/8 bg-[#140d09] flex items-center justify-between gap-1 shrink-0">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold text-[#e6be8a]">
                <MessageCircle className="w-3.5 h-3.5 text-[#d98a4e]" strokeWidth={1.7} />
                Table chat
              </span>
              <div className="flex items-center gap-1.5">
                {hasOfflineBots && (
                  <button
                    type="button"
                    onClick={() => {
                      soundManager.playUiTick();
                      setBotsMuted((m) => !m);
                    }}
                    title={botsMuted ? 'Unmute bot chatter' : 'Mute bot chatter'}
                    aria-label={botsMuted ? 'Unmute bot chatter' : 'Mute bot chatter'}
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-medium border cursor-pointer transition-colors ${
                      botsMuted
                        ? 'bg-[#381d17] border-[#b8463e]/45 text-[#f2a69e]'
                        : 'bg-[#241912] border-[#f5efe6]/10 text-[#b8a999] hover:text-[#faf4ea]'
                    }`}
                  >
                    {botsMuted ? (
                      <VolumeX className="w-2.5 h-2.5" strokeWidth={1.8} />
                    ) : (
                      <Volume2 className="w-2.5 h-2.5" strokeWidth={1.8} />
                    )}
                    <span>{botsMuted ? 'Muted' : 'Bots'}</span>
                  </button>
                )}
                <span className="font-mono-num text-[10px] text-[#8c7b6b]">
                  {chatCount}
                </span>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto thin-scroll p-2 space-y-1.5">
              {chatMessages.length === 0 ? (
                <p className="text-[10.5px] text-[#7c6d5f] py-4 text-center leading-snug">
                  Say hello or send a quick reaction
                </p>
              ) : (
                chatMessages.map((m) => (
                  <div
                    key={m.id}
                    className="px-2 py-1.5 rounded-lg bg-[#120c08]/90 border border-[#f5efe6]/6 text-[11px] space-y-0.5"
                  >
                    <div className="flex items-center gap-1">
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: m.senderColor }}
                      />
                      <span className="font-medium text-[#e8d9c8] truncate">{m.senderName}</span>
                    </div>
                    <p
                      className={`leading-snug break-words ${
                        m.isReaction ? 'text-[#f2cfa0] font-medium' : 'text-[#cfc0b0]'
                      }`}
                    >
                      {m.text}
                    </p>
                  </div>
                ))
              )}
              <div ref={desktopChatEndRef} />
            </div>

            <div className="p-2 border-t border-[#f5efe6]/8 bg-[#140d09] space-y-1.5 shrink-0">
              <div className="flex flex-wrap gap-1">
                {QUICK_REACTIONS.map((phrase) => (
                  <button
                    key={phrase}
                    type="button"
                    onClick={() => handleSendChat(phrase, true)}
                    className="px-1.5 py-0.5 rounded bg-[#241912] hover:bg-[#312218] border border-[#f5efe6]/10 text-[9.5px] text-[#e6be8a] cursor-pointer transition-colors"
                  >
                    {phrase}
                  </button>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSendChat(chatDraft, false);
                }}
                className="flex items-center gap-1"
              >
                <input
                  type="text"
                  value={chatDraft}
                  onChange={(e) => setChatDraft(e.target.value)}
                  maxLength={140}
                  placeholder="Message..."
                  className="flex-1 min-w-0 px-2 py-1 rounded-md bg-[#0f0a07] border border-[#f5efe6]/12 text-[11px] text-[#faf4ea] placeholder-[#7c6d5f] focus:outline-none focus:border-[#d98a4e]"
                />
                <button
                  type="submit"
                  disabled={!chatDraft.trim()}
                  className="w-7 h-7 rounded-md bg-[#c47438] hover:bg-[#d48244] disabled:opacity-35 text-[#170f0a] flex items-center justify-center cursor-pointer transition-colors shrink-0"
                  aria-label="Send message"
                >
                  <Send className="w-3 h-3" strokeWidth={1.8} />
                </button>
              </form>
            </div>
          </div>
        )}

        {/* Bottom-Left Turn Status & Primary Action */}
        <div className={isPhoneLandscape ? 'space-y-1.5' : 'space-y-2'}>
          {!isPhoneLandscape && (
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
          )}

          {isHumanTurn && !isAnimatingRoll && gameState.phase === 'ROLL' && currentPlayer.inJail && (
            <div className="flex flex-col gap-1">
              <button
                onClick={handlePayBail}
                disabled={currentPlayer.cash < JAIL_BAIL}
                className="w-full py-1.5 px-2.5 rounded-lg bg-[#332318] hover:bg-[#422d1f] disabled:opacity-35 text-[#e8be8c] border border-[#c87d44]/40 font-medium text-[11px] cursor-pointer transition-colors"
              >
                Bail · <span className="font-mono-num">{formatKwacha(JAIL_BAIL)}</span>
              </button>
              {currentPlayer.getOutOfJailCards > 0 && (
                <button
                  onClick={handleUseJailCard}
                  className="w-full py-1.5 px-2.5 rounded-lg bg-[#244e7a] hover:bg-[#2d5f94] text-[#faf4ea] font-medium text-[11px] flex items-center justify-center gap-1 cursor-pointer transition-colors"
                >
                  <KeyRound className="w-3 h-3" strokeWidth={1.6} /> Jail card
                </button>
              )}
            </div>
          )}

          {isHumanTurn && gameState.phase === 'ROLL' && (
            <button
              onClick={() => handleHumanRoll()}
              disabled={isAnimatingRoll}
              className={`w-full ${
                isPhoneLandscape ? 'py-2.5 px-3 text-xs' : 'py-3 px-4 text-sm'
              } rounded-xl bg-[#c47438] hover:bg-[#d48244] active:scale-[0.98] disabled:opacity-55 text-[#170f0a] font-semibold flex items-center justify-center gap-1.5 shadow-[0_8px_22px_rgba(0,0,0,0.45)] cursor-pointer transition-[background-color,transform] duration-150`}
            >
              <Dices className="w-4 h-4" strokeWidth={1.8} />
              {isAnimatingRoll ? 'Rolling...' : 'Roll dice'}
            </button>
          )}

          {isHumanTurn && !isAnimatingRoll && gameState.phase === 'END_TURN' && (
            <button
              onClick={handleEndTurn}
              className={`w-full ${
                isPhoneLandscape ? 'py-2.5 px-3 text-xs' : 'py-3 px-4 text-sm'
              } rounded-xl bg-[#236b44] hover:bg-[#2a7d50] active:scale-[0.98] text-[#faf4ea] font-semibold shadow-[0_8px_22px_rgba(0,0,0,0.45)] cursor-pointer transition-[background-color,transform] duration-150`}
            >
              {gameState.rolledDoubles && !currentPlayer.inJail ? 'Roll again' : 'End turn'}
            </button>
          )}

          {isPhoneLandscape && !isHumanTurn && (
            <div className="px-2.5 py-2 rounded-lg bg-[#1b120d]/90 border border-[#f5efe6]/10 text-center text-[11px] text-[#d6c6b6] truncate">
              {currentPlayer.name}&apos;s turn
            </div>
          )}
        </div>
      </div>

      {/* ================= CENTER BOARD (MAX-HEIGHT ON PHONE LANDSCAPE) ================= */}
      <div
        className={`flex-1 min-w-0 min-h-0 flex flex-col items-center justify-center overflow-visible ${
          isPhoneLandscape ? 'px-3 py-1' : 'px-4 py-2 sm:px-6 sm:py-3.5 gap-5'
        }`}
      >
        {/* Quiet 1-line Tabletop Event Ticker (Desktop Landscape only — moved to left rail on phones) */}
        {!isPhoneLandscape && latestLog && (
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

        <div className="board-slot aspect-square flex items-center justify-center overflow-visible">
          <Board
            state={gameState}
            viewMode={viewMode}
            diceOverlay={diceOverlay}
            canInteractiveRoll={
              isHumanTurn &&
              gameState.phase === 'ROLL' &&
              !isAnimatingRoll &&
              activeBoardBuildMode === 'none'
            }
            onInteractiveThrow={(vector) => handleHumanRoll(vector)}
            movingToken={movingToken}
            cameraFocusPos={cameraFocusPos}
            cameraEffect={cameraEffect}
            flyingCardDeck={flyingCardDeck}
            highlightedSpaceIds={highlightedBoardSpaceIds}
            highlightTone={activeBoardBuildMode === 'sell' ? 'sell' : 'build'}
            landingSpaceId={landingSpaceId}
            activeNotice={activeNotice}
            passGoPopKey={passGoPopKey}
            speedMultiplier={speedMultiplier}
            onSelectSpace={(id) => {
              if (isAnimatingRoll) return;
              if (activeBoardBuildMode === 'build') {
                if (buildableSpaceIds.includes(id)) {
                  handleBuildHouse(id);
                } else {
                  soundManager.playUiTick();
                  setBoardBuildMode('none');
                }
                return;
              }
              if (activeBoardBuildMode === 'sell') {
                if (sellableSpaceIds.includes(id)) {
                  handleSellHouse(id);
                } else {
                  soundManager.playUiTick();
                  setBoardBuildMode('none');
                }
                return;
              }
              soundManager.playUiTick();
              setSelectedSpaceId(id);
            }}
          />
        </div>
      </div>

      {/* ================= LANDSCAPE RIGHT RAIL (Slim Scrollable Plaques on Phone, Full on Desktop) ================= */}
      <div
        className={`hidden landscape:flex flex-col justify-center items-stretch h-full z-20 shrink-0 relative safe-pad-right ${
          isPhoneLandscape
            ? 'w-[164px] py-2 pl-1 pr-2 gap-1.5'
            : 'w-[196px] sm:w-[208px] py-3.5 pr-4 pl-1.5 gap-3'
        }`}
      >
        <div
          className={`flex flex-col ${
            isPhoneLandscape
              ? 'gap-1.5 overflow-y-auto thin-scroll max-h-[calc(100dvh-42px)] py-1 pl-2 pr-1.5'
              : 'gap-3'
          }`}
        >
          {gameState.players.map((p, idx) => {
            const selectable = isPickingTradePartner && !p.bankrupt && p.id !== currentPlayer.id;
            return (
              <PlayerHudCard
                key={p.id}
                player={p}
                state={gameState}
                isActive={idx === gameState.currentPlayerIndex}
                cashDelta={cashDeltas[p.id]?.amount}
                slim={isPhoneLandscape}
                isOffline={disconnectedSeatByPlayerId.has(p.id)}
                tradeSelectable={selectable}
                tradePickingActive={isPickingTradePartner}
                onSelectForTrade={handlePickTradePartner}
              />
            );
          })}
        </div>

        <button
          onClick={() => {
            soundManager.playUiTick();
            setShowLogDrawer(true);
          }}
          title="Open match log"
          className={`flex items-center justify-between px-2.5 ${
            isPhoneLandscape ? 'py-1 text-[10px]' : 'py-1.5 text-[11px] mt-1'
          } rounded-lg bg-[#1b120d]/85 hover:bg-[#241912] border border-[#f5efe6]/10 text-[#b8a999] hover:text-[#f5efe6] cursor-pointer transition-colors shrink-0`}
        >
          <span className="flex items-center gap-1.5">
            <span>Match log</span>
          </span>
          <ChevronLeft className="w-3.5 h-3.5" strokeWidth={1.6} />
        </button>
      </div>

      {/* ================= PORTRAIT BOTTOM CONTROLS (Fallback) ================= */}
      <div className="flex landscape:hidden w-full items-center justify-between gap-2 px-3 pb-2.5 pt-1 z-20 shrink-0">
        <div className="flex items-center gap-1.5">
          <button
            onClick={handleToggleTradePicker}
            disabled={!canOpenSideTools || gameState.phase === 'DEBT'}
            className={`w-10 h-10 rounded-xl disabled:opacity-40 border flex items-center justify-center cursor-pointer active:scale-95 transition-colors ${
              isPickingTradePartner
                ? 'bg-[#362417] border-[#d98a4e] text-[#faf4ea]'
                : 'bg-[#241912] border-[#f5efe6]/12 text-[#d98a4e]'
            }`}
            aria-label={isPickingTradePartner ? 'Cancel trade' : 'Trade'}
          >
            <Handshake className="w-4.5 h-4.5" strokeWidth={1.6} />
          </button>
          <button
            onClick={() => {
              soundManager.playUiTick();
              setBoardBuildMode('none');
              setShowProperties(true);
            }}
            disabled={!canOpenSideTools}
            className="w-10 h-10 rounded-xl bg-[#241912] disabled:opacity-40 text-[#d98a4e] border border-[#f5efe6]/12 flex items-center justify-center cursor-pointer active:scale-95 transition-colors"
            aria-label="Deeds"
          >
            <Landmark className="w-4.5 h-4.5" strokeWidth={1.6} />
          </button>
          {ownsAnyColorSet && canOpenSideTools && (
            <button
              onClick={() => handleToggleBuildMode('build')}
              disabled={buildableSpaceIds.length === 0}
              className={`h-10 px-2.5 rounded-xl disabled:opacity-40 border text-xs font-medium flex items-center gap-1 cursor-pointer active:scale-95 transition-colors ${
                activeBoardBuildMode === 'build'
                  ? 'bg-[#1f6e46] border-[#2da366] text-[#faf4ea]'
                  : 'bg-[#241912] border-[#f5efe6]/12 text-[#8be3b0]'
              }`}
              aria-label="Build house"
            >
              <Home className="w-3.5 h-3.5" strokeWidth={1.7} />
              <span>Build</span>
            </button>
          )}
          {sellableSpaceIds.length > 0 && canOpenSideTools && (
            <button
              onClick={() => handleToggleBuildMode('sell')}
              className={`h-10 px-2.5 rounded-xl border text-xs font-medium flex items-center gap-1 cursor-pointer active:scale-95 transition-colors ${
                activeBoardBuildMode === 'sell'
                  ? 'bg-[#942622] border-[#c43b33] text-[#faf4ea]'
                  : 'bg-[#241912] border-[#f5efe6]/12 text-[#f09e97]'
              }`}
              aria-label="Sell house"
            >
              <span>Sell</span>
            </button>
          )}
        </div>

        <div className="flex-1 flex items-center justify-end gap-1.5">
          {isHumanTurn && !isAnimatingRoll && gameState.phase === 'ROLL' && currentPlayer.inJail && (
            <button
              onClick={handlePayBail}
              disabled={currentPlayer.cash < JAIL_BAIL}
              className="px-3 py-2 rounded-xl bg-[#332318] text-[#e8be8c] border border-[#c87d44]/40 font-medium text-xs cursor-pointer"
            >
              Bail
            </button>
          )}

          {isHumanTurn && gameState.phase === 'ROLL' && (
            <button
              onClick={() => handleHumanRoll()}
              disabled={isAnimatingRoll}
              className="flex-1 max-w-[210px] py-2.5 px-5 rounded-xl bg-[#c47438] hover:bg-[#d48244] disabled:opacity-55 text-[#170f0a] font-semibold text-sm flex items-center justify-center gap-2 shadow-lg cursor-pointer active:scale-[0.98]"
            >
              <Dices className="w-4 h-4" strokeWidth={1.8} />
              {isAnimatingRoll ? 'Rolling...' : 'Roll dice'}
            </button>
          )}

          {isHumanTurn && !isAnimatingRoll && gameState.phase === 'END_TURN' && (
            <button
              onClick={handleEndTurn}
              className="flex-1 max-w-[210px] py-2.5 px-5 rounded-xl bg-[#236b44] text-[#faf4ea] font-semibold text-sm shadow-lg cursor-pointer active:scale-[0.98]"
            >
              {gameState.rolledDoubles && !currentPlayer.inJail ? 'Roll again' : 'End turn'}
            </button>
          )}

          {!isHumanTurn && (
            <div className="px-4 py-2 rounded-xl bg-[#241912] border border-[#f5efe6]/10 text-[#d6c6b6] text-xs">
              {currentPlayer.name}&apos;s turn
            </div>
          )}
        </div>
      </div>

      {/* ================= SOFT PORTRAIT ROTATE PROMPT (MOBILE PHONES) ================= */}
      {showRotateOverlay && (
        <div className="fixed inset-0 z-50 bg-[#140d09]/92 backdrop-blur-sm flex items-center justify-center p-6">
          <div className="w-full max-w-xs bg-[#241912] border border-[#c87d44]/40 rounded-2xl p-6 text-center shadow-2xl space-y-4 animate-sheet-rise">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-[#1b120d] border border-[#c87d44]/40 flex items-center justify-center text-[#e6be8a]">
              <Smartphone className="w-7 h-7 -rotate-90 transition-transform" strokeWidth={1.6} />
            </div>

            <div className="space-y-1.5">
              <h2 className="font-display text-lg font-bold text-[#faf4ea]">
                Rotate for full tabletop
              </h2>
              <p className="text-xs text-[#b8a999] leading-relaxed">
                Turn your phone sideways to play Zambia Monopoly in full landscape view with larger towns and controls.
              </p>
            </div>

            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={toggleFullscreen}
                className="w-full py-2.5 px-4 rounded-xl bg-[#c47438] hover:bg-[#d48244] text-[#170f0a] font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <Maximize2 className="w-3.5 h-3.5" strokeWidth={1.8} />
                Enter fullscreen landscape
              </button>

              <button
                type="button"
                onClick={() => {
                  soundManager.playUiTick();
                  setDismissRotatePrompt(true);
                }}
                className="w-full py-2 px-4 rounded-xl bg-transparent hover:bg-[#f5efe6]/8 text-[#b8a999] hover:text-[#f5efe6] font-medium text-xs cursor-pointer transition-colors"
              >
                Continue in portrait
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MOBILE TABLE CHAT POPUP MODAL ================= */}
      {showChatPopup && isChatEnabled && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4"
          onClick={() => setShowChatPopup(false)}
        >
          <div
            className="w-full max-w-sm h-[72dvh] max-h-[460px] rounded-2xl bg-[#201610] border border-[#c87d44]/40 shadow-[0_24px_56px_rgba(0,0,0,0.75)] flex flex-col overflow-hidden animate-sheet-rise"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#18100b] border-b border-[#f5efe6]/10 px-4 py-3 flex items-center justify-between gap-2 shrink-0">
              <span className="font-display font-semibold text-sm text-[#faf4ea] flex items-center gap-2">
                <MessageCircle className="w-4 h-4 text-[#d98a4e]" strokeWidth={1.7} />
                Table chat
              </span>
              <div className="flex items-center gap-1.5">
                {hasOfflineBots && (
                  <button
                    type="button"
                    onClick={() => {
                      soundManager.playUiTick();
                      setBotsMuted((m) => !m);
                    }}
                    title={botsMuted ? 'Unmute bot chatter' : 'Mute bot chatter'}
                    aria-label={botsMuted ? 'Unmute bot chatter' : 'Mute bot chatter'}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium border cursor-pointer transition-colors ${
                      botsMuted
                        ? 'bg-[#381d17] border-[#b8463e]/45 text-[#f2a69e]'
                        : 'bg-[#241912] border-[#f5efe6]/10 text-[#b8a999] hover:text-[#faf4ea]'
                    }`}
                  >
                    {botsMuted ? (
                      <VolumeX className="w-3 h-3" strokeWidth={1.8} />
                    ) : (
                      <Volume2 className="w-3 h-3" strokeWidth={1.8} />
                    )}
                    <span>{botsMuted ? 'Muted' : 'Mute bots'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowChatPopup(false)}
                  className="p-1 text-[#a69584] hover:text-[#f5efe6] hover:bg-[#f5efe6]/10 rounded-lg cursor-pointer"
                  aria-label="Close chat"
                >
                  <X className="w-4.5 h-4.5" strokeWidth={1.6} />
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto thin-scroll p-3 space-y-2">
              {chatMessages.length === 0 ? (
                <p className="text-xs text-[#7c6d5f] py-8 text-center">
                  Send a quick reaction or message to the table
                </p>
              ) : (
                chatMessages.map((m) => (
                  <div
                    key={m.id}
                    className="px-3 py-2 rounded-lg bg-[#160f0a] border border-[#f5efe6]/8 text-xs space-y-0.5"
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: m.senderColor }}
                      />
                      <span className="font-medium text-[#e8d9c8]">{m.senderName}</span>
                    </div>
                    <p
                      className={`break-words ${
                        m.isReaction ? 'text-[#f2cfa0] font-medium' : 'text-[#cfc0b0]'
                      }`}
                    >
                      {m.text}
                    </p>
                  </div>
                ))
              )}
              <div ref={popupChatEndRef} />
            </div>

            <div className="p-3 border-t border-[#f5efe6]/10 bg-[#18100b] space-y-2 shrink-0">
              <div className="flex flex-wrap gap-1.5">
                {QUICK_REACTIONS.map((phrase) => (
                  <button
                    key={phrase}
                    type="button"
                    onClick={() => handleSendChat(phrase, true)}
                    className="px-2 py-1 rounded-md bg-[#241912] hover:bg-[#312218] border border-[#f5efe6]/10 text-[11px] text-[#e6be8a] cursor-pointer transition-colors"
                  >
                    {phrase}
                  </button>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSendChat(chatDraft, false);
                }}
                className="flex items-center gap-1.5"
              >
                <input
                  type="text"
                  value={chatDraft}
                  onChange={(e) => setChatDraft(e.target.value)}
                  maxLength={140}
                  placeholder="Say something..."
                  className="flex-1 px-2.5 py-1.5 rounded-lg bg-[#120c08] border border-[#f5efe6]/12 text-xs text-[#faf4ea] placeholder-[#7c6d5f] focus:outline-none focus:border-[#d98a4e]"
                />
                <button
                  type="submit"
                  disabled={!chatDraft.trim()}
                  className="w-8 h-8 rounded-lg bg-[#c47438] hover:bg-[#d48244] disabled:opacity-35 text-[#170f0a] flex items-center justify-center cursor-pointer transition-colors shrink-0"
                  aria-label="Send message"
                >
                  <Send className="w-3.5 h-3.5" strokeWidth={1.8} />
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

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
            <div className="bg-[#18100b] border-b border-[#f5efe6]/10 px-4 py-3 flex items-center justify-between gap-2">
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
              <span className="font-display font-semibold text-sm text-[#f5efe6]">Settings</span>
              <button
                onClick={() => setShowSettings(false)}
                className="p-1 text-[#a69584] hover:text-[#f5efe6] hover:bg-[#f5efe6]/10 rounded-lg cursor-pointer"
              >
                <X className="w-4.5 h-4.5" strokeWidth={1.6} />
              </button>
            </div>
            <div className="p-4 space-y-2.5 max-h-[82vh] overflow-y-auto thin-scroll">
              {/* Audio Controls */}
              <div className="space-y-2">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#9c8c7c] px-1">
                  Audio
                </p>

                <div className="rounded-xl bg-[#1b130e] border border-[#f5efe6]/10 overflow-hidden">
                  <button
                    onClick={toggleDrums}
                    className="w-full py-2.5 px-3.5 hover:bg-[#2b1e16] text-xs font-medium text-[#f5efe6] flex items-center justify-between cursor-pointer transition-colors"
                  >
                    <span className="flex items-center gap-2">
                      <Drum className="w-4 h-4 text-[#d98a4e]" strokeWidth={1.6} />
                      Ngoma background drums
                    </span>
                    <span className={`font-mono-num text-[11px] ${drumsEnabled ? 'text-[#6ed198]' : 'text-[#8c7b6b]'}`}>
                      {drumsEnabled ? 'On' : 'Off'}
                    </span>
                  </button>

                  <div className="px-3.5 pb-2.5 pt-1 border-t border-[#f5efe6]/6 flex items-center gap-2.5">
                    <span className="text-[11px] text-[#a69584] shrink-0">Volume</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={Math.round(drumVolume * 100)}
                      onChange={(e) => handleDrumVolumeChange(Number(e.target.value) / 100)}
                      className="flex-1 accent-[#c87d44] cursor-pointer h-1.5"
                      aria-label="Drum volume"
                    />
                    <span className="font-mono-num text-[10.5px] text-[#e6be8a] w-8 text-right">
                      {Math.round(drumVolume * 100)}%
                    </span>
                  </div>
                </div>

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
              </div>

              {/* Tabletop & Display Controls */}
              <div className="space-y-2 pt-1">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#9c8c7c] px-1">
                  Tabletop &amp; Motion
                </p>

                <button
                  onClick={toggleViewMode}
                  className="w-full py-2.5 px-3.5 rounded-xl bg-[#1b130e] hover:bg-[#2b1e16] border border-[#f5efe6]/10 text-xs font-medium text-[#f5efe6] flex items-center justify-between cursor-pointer transition-colors"
                >
                  <span className="flex items-center gap-2">
                    <Box className="w-4 h-4 text-[#d98a4e]" strokeWidth={1.6} />
                    Tabletop camera
                  </span>
                  <span className="font-mono-num font-semibold text-[11px] text-[#e6be8a]">
                    {viewMode === '3d' ? '3D Tilt' : 'Flat'}
                  </span>
                </button>

                <button
                  onClick={() => {
                    soundManager.playUiTick();
                    setSpeedMultiplier((s) => (s === 1 ? 2 : 1));
                  }}
                  className="w-full py-2.5 px-3.5 rounded-xl bg-[#1b130e] hover:bg-[#2b1e16] border border-[#f5efe6]/10 text-xs font-medium text-[#f5efe6] flex items-center justify-between cursor-pointer transition-colors"
                >
                  <span className="flex items-center gap-2">
                    <FastForward className="w-4 h-4 text-[#d98a4e]" strokeWidth={1.6} />
                    Animation speed
                  </span>
                  <span className="font-mono-num font-semibold text-[11px] text-[#e6be8a]">
                    {speedMultiplier}x
                  </span>
                </button>

                <button
                  onClick={toggleFullscreen}
                  className="w-full py-2.5 px-3.5 rounded-xl bg-[#1b130e] hover:bg-[#2b1e16] border border-[#f5efe6]/10 text-xs font-medium text-[#f5efe6] flex items-center justify-between cursor-pointer transition-colors"
                >
                  <span className="flex items-center gap-2">
                    {isFullscreen ? (
                      <Minimize2 className="w-4 h-4 text-[#d98a4e]" strokeWidth={1.6} />
                    ) : (
                      <Maximize2 className="w-4 h-4 text-[#d98a4e]" strokeWidth={1.6} />
                    )}
                    Fullscreen mode
                  </span>
                  <span className="font-mono-num text-[11px] text-[#e6be8a]">
                    {isFullscreen ? 'On' : 'Off'}
                  </span>
                </button>
              </div>

              {/* Match Controls */}
              <div className="space-y-2 pt-1">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#9c8c7c] px-1">
                  {isOnlinePlaying ? `Online room · ${online.room?.code}` : 'Match'}
                </p>

                {isOnlinePlaying && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const clean = onlineNameDraft.trim().slice(0, 18);
                      if (!clean) return;
                      soundManager.playUiTick();
                      online.setNickname(clean);
                      online.send({ type: 'UPDATE_SEAT', name: clean });
                    }}
                    className="rounded-xl bg-[#1b130e] border border-[#f5efe6]/10 p-2.5 space-y-1.5"
                  >
                    <label
                      htmlFor="ingame-online-nickname"
                      className="block text-[11px] text-[#a69584]"
                    >
                      Your online nickname
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        id="ingame-online-nickname"
                        type="text"
                        value={onlineNameDraft}
                        onChange={(e) => setOnlineNameDraft(e.target.value)}
                        maxLength={18}
                        placeholder="Enter nickname"
                        className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#120c08] border border-[#f5efe6]/12 text-xs text-[#faf4ea] placeholder-[#7c6d5f] focus:outline-none focus:border-[#d98a4e]"
                      />
                      <button
                        type="submit"
                        disabled={!onlineNameDraft.trim()}
                        className="px-2.5 py-1.5 rounded-lg bg-[#c47438] hover:bg-[#d48244] disabled:opacity-40 text-[#170f0a] font-semibold text-xs cursor-pointer transition-colors shrink-0"
                      >
                        Save
                      </button>
                    </div>
                  </form>
                )}

                {isOnlinePlaying && online.room?.isHost && disconnectedSeatByPlayerId.size > 0 && (
                  <div className="space-y-1.5">
                    {Array.from(disconnectedSeatByPlayerId).map((pid) => {
                      const pl = gameState.players.find((x) => x.id === pid);
                      if (!pl) return null;
                      return (
                        <button
                          key={pid}
                          onClick={() => {
                            soundManager.playUiTick();
                            online.send({ type: 'REPLACE_WITH_BOT', playerId: pid, difficulty: 'medium' });
                          }}
                          className="w-full py-2 px-3 rounded-xl bg-[#2a1d14] hover:bg-[#38261a] border border-[#c87d44]/40 text-xs font-medium text-[#f2cfa0] cursor-pointer transition-colors"
                        >
                          Replace {pl.name} with AI
                        </button>
                      );
                    })}
                  </div>
                )}

                {isOnlinePlaying ? (
                  <button
                    onClick={() => {
                      cancelAnimations();
                      setShowSettings(false);
                      online.leaveRoom();
                    }}
                    className="w-full py-2.5 px-3.5 rounded-xl bg-[#361916] hover:bg-[#47211d] border border-[#b8463e]/35 text-[#f09e97] font-medium text-xs cursor-pointer transition-colors"
                  >
                    Leave online room
                  </button>
                ) : (
                  <>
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
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= GAMEPLAY OVERLAY MODALS ================= */}
      {((!isAnimatingRoll && !flyingCardDeck && !diceOverlay) || isDismissingCard) && (
        <ActionModals
          state={gameState}
          localPlayerId={localPlayerId}
          dismissingCard={isDismissingCard}
          onBuy={() =>
            isOnlinePlaying
              ? online.send({ type: 'BUY' })
              : setGameState((prev) => (prev ? buyCurrentProperty(prev) : prev))
          }
          onStartAuction={() =>
            isOnlinePlaying
              ? online.send({ type: 'START_AUCTION' })
              : setGameState((prev) => (prev ? startAuction(prev) : prev))
          }
          onBid={(pid, amt) =>
            isOnlinePlaying
              ? online.send({ type: 'BID', amount: amt })
              : setGameState((prev) => (prev ? placeAuctionBid(prev, pid, amt) : prev))
          }
          onPassAuction={(pid) =>
            isOnlinePlaying
              ? online.send({ type: 'PASS_AUCTION' })
              : setGameState((prev) => (prev ? passAuction(prev, pid) : prev))
          }
          onResolveCard={() => {
            if (isOnlinePlaying) {
              online.send({ type: 'RESOLVE_CARD' });
            } else if (gameState) {
              void executeAnimatedCardResolve(gameState);
            }
          }}
          onPayDebt={() =>
            isOnlinePlaying
              ? online.send({ type: 'PAY_DEBT' })
              : setGameState((prev) => (prev ? payPendingDebt(prev) : prev))
          }
          onDeclareBankruptcy={() =>
            isOnlinePlaying
              ? online.send({ type: 'BANKRUPT' })
              : setGameState((prev) =>
                  prev && prev.pendingDebt ? declareBankruptcy(prev, prev.pendingDebt.debtorId) : prev,
                )
          }
          onOpenProperties={() => setShowProperties(true)}
          onNewGame={() => {
            if (isOnlinePlaying) {
              online.leaveRoom();
            } else {
              handleNewGame();
            }
          }}
        />
      )}

      {selectedSpaceId !== null && (
        <DeedModal
          state={gameState}
          spaceId={selectedSpaceId}
          localPlayerId={localPlayerId}
          onClose={() => setSelectedSpaceId(null)}
          onBuildHouse={handleBuildHouse}
          onSellHouse={handleSellHouse}
          onMortgage={handleMortgage}
          onUnmortgage={handleUnmortgage}
        />
      )}

      {showProperties && (
        <PropertiesModal
          state={gameState}
          onClose={() => setShowProperties(false)}
          onBuildHouse={handleBuildHouse}
          onSellHouse={handleSellHouse}
          onMortgage={handleMortgage}
          onUnmortgage={handleUnmortgage}
          onUseJailCard={handleUseJailCard}
        />
      )}

      {/* ================= QUIET TRADE TARGET PROMPT ================= */}
      {isPickingTradePartner && (
        <div className="fixed top-3 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 px-4 py-2 rounded-xl bg-[#1b130e]/95 border border-[#d98a4e]/60 shadow-[0_12px_32px_rgba(0,0,0,0.6)] animate-sheet-rise">
          <span className="text-xs text-[#f5efe6]">Select a player card to trade with</span>
          <button
            type="button"
            onClick={() => {
              soundManager.playUiTick();
              setIsPickingTradePartner(false);
            }}
            className="text-xs text-[#b8a999] hover:text-[#faf4ea] cursor-pointer transition-colors"
          >
            Cancel
          </button>
        </div>
      )}

      {/* ================= QUIET BOARD BUILD / SELL PROMPT ================= */}
      {activeBoardBuildMode !== 'none' && (
        <div
          className={`fixed top-3 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 px-4 py-2 rounded-xl bg-[#1b130e]/95 border shadow-[0_12px_32px_rgba(0,0,0,0.6)] animate-sheet-rise ${
            activeBoardBuildMode === 'build' ? 'border-[#2da366]/65' : 'border-[#c43b33]/65'
          }`}
        >
          <span className="text-xs text-[#f5efe6]">
            {activeBoardBuildMode === 'build'
              ? 'Click a highlighted property to build a house'
              : 'Click a highlighted property to sell a house'}
          </span>
          <button
            type="button"
            onClick={() => {
              soundManager.playUiTick();
              setBoardBuildMode('none');
            }}
            className="text-xs text-[#b8a999] hover:text-[#faf4ea] cursor-pointer transition-colors"
          >
            Done
          </button>
        </div>
      )}

      {tradePartnerId && !gameState.pendingTrade && (
        <TradeModal
          state={gameState}
          partnerId={tradePartnerId}
          isOnline={isOnlinePlaying}
          onClose={() => setTradePartnerId(null)}
          onSwitchPartner={() => {
            setTradePartnerId(null);
            setIsPickingTradePartner(true);
          }}
          onExecuteTrade={(offer) => setGameState((prev) => (prev ? executeTrade(prev, offer) : prev))}
          onSendOnlineProposal={(offer) => online.send({ type: 'PROPOSE_TRADE', offer })}
        />
      )}

      {/* Incoming trade offer (online: shown only to recipient; local: bot offer to human) */}
      {gameState.pendingTrade &&
        (!isOnlinePlaying || gameState.pendingTrade.toPlayerId === localPlayerId) && (
          <TradeModal
            key={gameState.pendingTrade.id}
            state={gameState}
            partnerId={gameState.pendingTrade.fromPlayerId}
            incomingOffer={gameState.pendingTrade}
            isOnline={isOnlinePlaying}
            onClose={() => {
              if (isOnlinePlaying) {
                online.send({ type: 'REJECT_TRADE' });
              } else {
                setGameState((prev) => (prev ? dismissPendingTrade(prev) : prev));
              }
            }}
            onExecuteTrade={(offer) =>
              setGameState((prev) => (prev ? executeTrade(prev, offer) : prev))
            }
            onAcceptOnlineTrade={() => online.send({ type: 'ACCEPT_TRADE' })}
            onCounterOnlineTrade={(offer) => online.send({ type: 'COUNTER_TRADE', offer })}
            onRejectOnlineTrade={() => online.send({ type: 'REJECT_TRADE' })}
          />
        )}

      {/* Online waiting pill when you proposed a trade and the other player is deciding */}
      {isOnlinePlaying &&
        gameState.pendingTrade &&
        gameState.pendingTrade.fromPlayerId === localPlayerId && (
          <div className="fixed top-3 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-xl bg-[#1b130e]/95 border border-[#d98a4e]/55 text-xs text-[#f5efe6] shadow-lg animate-sheet-rise">
            Waiting for{' '}
            {gameState.players.find((p) => p.id === gameState.pendingTrade?.toPlayerId)?.name ??
              'player'}{' '}
            to respond to trade
          </div>
        )}
    </div>
  );
}

export default App;
