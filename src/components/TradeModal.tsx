import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, Check, KeyRound, Loader2, Minus, Plus, X } from 'lucide-react';
import {
  COLOR_GROUP_META,
  JAIL_BAIL,
  ZAMBIA_BOARD,
  formatKwacha,
  getGroupSpaceIds,
} from '../data/zambiaBoard';
import { evaluateBotTradeResponse } from '../engine/botAI';
import { BoardSpace, GameState, Player, TradeOffer } from '../types/game';
import { soundManager } from '../utils/sound';
import { TokenPiece } from './TokenPiece';

interface TradeModalProps {
  state: GameState;
  partnerId: string;
  incomingOffer?: TradeOffer | null;
  isOnline?: boolean;
  onClose: () => void;
  onSwitchPartner?: () => void;
  onExecuteTrade: (offer: TradeOffer) => void;
  onLogBotRejection?: (offer: TradeOffer, reason: string) => void;
  onSendOnlineProposal?: (offer: Omit<TradeOffer, 'id'>) => void;
  onAcceptOnlineTrade?: () => void;
  onCounterOnlineTrade?: (offer: Omit<TradeOffer, 'id'>) => void;
  onRejectOnlineTrade?: () => void;
}

type TradeStage = 'compose' | 'review';
type SideActor = 'me' | 'partner';

const CASH_STEP = 200;

interface TradePlayerCardProps {
  player: Player;
  state: GameState;
  tradableSpaces: BoardSpace[];
  selectedPropIds: number[];
  selectedCash: number;
  selectedJailCards: number;
  editable: boolean;
  subtitle: string;
  onToggleProp: (spaceId: number) => void;
  onChangeCash: (nextCash: number) => void;
  onToggleJail: () => void;
}

const TradePlayerCard: React.FC<TradePlayerCardProps> = ({
  player,
  state,
  tradableSpaces,
  selectedPropIds,
  selectedCash,
  selectedJailCards,
  editable,
  subtitle,
  onToggleProp,
  onChangeCash,
  onToggleJail,
}) => {
  const visibleSpaces = editable
    ? tradableSpaces
    : tradableSpaces.filter((sp) => selectedPropIds.includes(sp.id));

  const getSpaceValue = (sp: BoardSpace) => {
    const prop = state.properties[sp.id];
    return prop?.mortgaged ? (sp.mortgageValue ?? 0) : (sp.price ?? 0);
  };

  const hasNothingInReview =
    !editable && visibleSpaces.length === 0 && selectedCash === 0 && selectedJailCards === 0;

  return (
    <div className="bg-[#1b130e] border border-[#f5efe6]/12 rounded-2xl flex flex-col overflow-hidden min-h-[260px] max-h-[68dvh]">
      {/* Card Header */}
      <div className="px-4 py-3 border-b border-[#f5efe6]/8 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className="w-8 h-8 rounded-lg bg-[#130d09] border flex items-center justify-center shrink-0"
            style={{ borderColor: player.token.color }}
          >
            <TokenPiece tokenId={player.token.id} size="xs" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-medium text-[#faf4ea] truncate leading-tight">
              {player.name}
            </p>
            <p className="text-[11px] text-[#9c8c7c] leading-tight mt-0.5">{subtitle}</p>
          </div>
        </div>
        <span className="font-mono-num text-xs text-[#d6c2ac] shrink-0">
          {formatKwacha(player.cash)}
        </span>
      </div>

      {/* Properties List */}
      <div className="flex-1 overflow-y-auto thin-scroll p-3 space-y-1.5">
        {/* Jail Pass Row (only if player holds one and either editing or included) */}
        {player.getOutOfJailCards > 0 && (editable || selectedJailCards > 0) && (
          <button
            type="button"
            disabled={!editable}
            onClick={onToggleJail}
            className={`w-full px-3 py-2 rounded-xl border text-left flex items-center justify-between gap-2 transition-[background-color,border-color] duration-150 ${
              editable ? 'cursor-pointer' : 'cursor-default'
            } ${
              selectedJailCards > 0
                ? 'bg-[#2a1d14] border-[#d98a4e]'
                : 'bg-[#140e0a] border-[#f5efe6]/8 hover:border-[#f5efe6]/20'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-1 h-5 rounded-full bg-[#d99b52] shrink-0" />
              <KeyRound className="w-3.5 h-3.5 text-[#c8a882] shrink-0" strokeWidth={1.6} />
              <span className="text-xs font-medium text-[#f5efe6] truncate">
                Jail pass{selectedJailCards > 1 ? ` ×${selectedJailCards}` : ''}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="font-mono-num text-[11px] text-[#a69584]">
                {formatKwacha(JAIL_BAIL * Math.max(1, selectedJailCards))}
              </span>
              {editable && (
                <span
                  className={`w-4 h-4 rounded-md border flex items-center justify-center transition-colors ${
                    selectedJailCards > 0
                      ? 'bg-[#c47438] border-[#c47438] text-[#170f0a]'
                      : 'border-[#f5efe6]/18'
                  }`}
                >
                  {selectedJailCards > 0 && <Check className="w-3 h-3" strokeWidth={2.4} />}
                </span>
              )}
            </div>
          </button>
        )}

        {visibleSpaces.map((sp) => {
          const selected = selectedPropIds.includes(sp.id);
          const prop = state.properties[sp.id];
          const colorHex = sp.colorGroup
            ? COLOR_GROUP_META[sp.colorGroup].hex
            : sp.type === 'airport'
              ? '#9c8f80'
              : '#527c8c';

          return (
            <button
              key={sp.id}
              type="button"
              disabled={!editable}
              onClick={() => onToggleProp(sp.id)}
              className={`w-full px-3 py-2 rounded-xl border text-left flex items-center justify-between gap-2 transition-[background-color,border-color] duration-150 ${
                editable ? 'cursor-pointer' : 'cursor-default'
              } ${
                selected
                  ? 'bg-[#2a1d14] border-[#d98a4e]'
                  : 'bg-[#140e0a] border-[#f5efe6]/8 hover:border-[#f5efe6]/20'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="w-1 h-5 rounded-full shrink-0"
                  style={{ backgroundColor: colorHex }}
                />
                <div className="min-w-0">
                  <p className="text-xs font-medium text-[#f5efe6] truncate leading-tight">
                    {sp.shortName}
                  </p>
                  {prop?.mortgaged && (
                    <p className="text-[10px] text-[#c77d76] leading-tight mt-0.5">Mortgaged</p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className="font-mono-num text-[11px] text-[#a69584]">
                  {formatKwacha(getSpaceValue(sp))}
                </span>
                {editable && (
                  <span
                    className={`w-4 h-4 rounded-md border flex items-center justify-center transition-colors ${
                      selected
                        ? 'bg-[#c47438] border-[#c47438] text-[#170f0a]'
                        : 'border-[#f5efe6]/18'
                    }`}
                  >
                    {selected && <Check className="w-3 h-3" strokeWidth={2.4} />}
                  </span>
                )}
              </div>
            </button>
          );
        })}

        {editable && tradableSpaces.length === 0 && player.getOutOfJailCards === 0 && (
          <p className="text-xs text-[#7c6d5f] py-8 text-center">No tradable properties</p>
        )}

        {hasNothingInReview && (
          <p className="text-xs text-[#7c6d5f] py-8 text-center">Nothing offered</p>
        )}
      </div>

      {/* Minimal Cash Footer */}
      {(editable || selectedCash > 0) && (
        <div className="px-3.5 py-2.5 border-t border-[#f5efe6]/8 bg-[#150f0b] flex items-center justify-between gap-2">
          <span className="text-xs text-[#9c8c7c]">Cash</span>

          {editable ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onChangeCash(Math.max(0, selectedCash - CASH_STEP))}
                disabled={selectedCash <= 0}
                className="w-7 h-7 rounded-lg bg-[#231912] hover:bg-[#2f2218] disabled:opacity-35 border border-[#f5efe6]/10 text-[#e8d9c8] flex items-center justify-center cursor-pointer transition-colors"
                aria-label="Decrease cash"
              >
                <Minus className="w-3.5 h-3.5" strokeWidth={1.8} />
              </button>

              <input
                type="number"
                min={0}
                max={player.cash}
                step={100}
                value={selectedCash === 0 ? '' : selectedCash}
                placeholder="K0"
                onChange={(e) => {
                  const raw = Number(e.target.value);
                  if (!Number.isFinite(raw)) {
                    onChangeCash(0);
                  } else {
                    onChangeCash(Math.max(0, Math.min(player.cash, Math.round(raw))));
                  }
                }}
                className="w-20 h-7 px-2 rounded-lg bg-[#100b08] border border-[#f5efe6]/12 text-center font-mono-num text-xs text-[#faf4ea] focus:outline-none focus:border-[#d98a4e]"
                aria-label={`${player.name} cash amount`}
              />

              <button
                type="button"
                onClick={() => onChangeCash(Math.min(player.cash, selectedCash + CASH_STEP))}
                disabled={selectedCash >= player.cash}
                className="w-7 h-7 rounded-lg bg-[#231912] hover:bg-[#2f2218] disabled:opacity-35 border border-[#f5efe6]/10 text-[#e8d9c8] flex items-center justify-center cursor-pointer transition-colors"
                aria-label="Increase cash"
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={1.8} />
              </button>
            </div>
          ) : (
            <span className="font-mono-num text-xs font-medium text-[#6ed198]">
              {formatKwacha(selectedCash)}
            </span>
          )}
        </div>
      )}
    </div>
  );
};

export const TradeModal: React.FC<TradeModalProps> = ({
  state,
  partnerId,
  incomingOffer = null,
  isOnline = false,
  onClose,
  onSwitchPartner,
  onExecuteTrade,
  onLogBotRejection,
  onSendOnlineProposal,
  onAcceptOnlineTrade,
  onCounterOnlineTrade,
  onRejectOnlineTrade,
}) => {
  // Always keep the human / initiating local player on the LEFT and the other player on the RIGHT
  const fromPlayer = incomingOffer
    ? (state.players.find((p) => p.id === incomingOffer.toPlayerId) ??
      state.players[state.currentPlayerIndex])
    : state.players[state.currentPlayerIndex];
  const partner = state.players.find((p) => p.id === partnerId && !p.bankrupt);

  const [offerProps, setOfferProps] = useState<number[]>(
    () => incomingOffer?.requestPropertyIds ?? [],
  );
  const [requestProps, setRequestProps] = useState<number[]>(
    () => incomingOffer?.offerPropertyIds ?? [],
  );
  const [offerCash, setOfferCash] = useState<number>(() => incomingOffer?.requestCash ?? 0);
  const [requestCash, setRequestCash] = useState<number>(() => incomingOffer?.offerCash ?? 0);
  const [offerJailCards, setOfferJailCards] = useState<number>(
    () => incomingOffer?.requestJailCards ?? 0,
  );
  const [requestJailCards, setRequestJailCards] = useState<number>(
    () => incomingOffer?.offerJailCards ?? 0,
  );

  const [stage, setStage] = useState<TradeStage>(() => (incomingOffer ? 'review' : 'compose'));
  const [activeEditor, setActiveEditor] = useState<SideActor>('me');
  const [reviewer, setReviewer] = useState<SideActor>(() => (incomingOffer ? 'me' : 'partner'));
  const [isCounterDraft, setIsCounterDraft] = useState(false);
  const [botThinking, setBotThinking] = useState(false);
  const botThinkTimerRef = useRef<number | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(() =>
    incomingOffer && partner ? `${partner.name} proposed a trade` : null,
  );

  useEffect(() => {
    return () => {
      if (botThinkTimerRef.current !== null) {
        window.clearTimeout(botThinkTimerRef.current);
      }
    };
  }, []);

  const isTradable = (spaceId: number, ownerId: string) => {
    const prop = state.properties[spaceId];
    if (!prop || prop.ownerId !== ownerId) return false;
    const sp = ZAMBIA_BOARD[spaceId];
    if (sp.colorGroup) {
      const groupIds = getGroupSpaceIds(sp.colorGroup);
      if (groupIds.some((id) => state.properties[id].houses > 0)) return false;
    }
    return true;
  };

  const myTradable = useMemo(
    () => ZAMBIA_BOARD.filter((s) => isTradable(s.id, fromPlayer.id)),
    [state.properties, fromPlayer.id],
  );

  const partnerTradable = useMemo(
    () => (partner ? ZAMBIA_BOARD.filter((s) => isTradable(s.id, partner.id)) : []),
    [state.properties, partner?.id],
  );

  if (!partner) return null;

  const clampedOfferCash = Math.min(offerCash, fromPlayer.cash);
  const clampedRequestCash = Math.min(requestCash, partner.cash);
  const clampedOfferJail = Math.min(offerJailCards, fromPlayer.getOutOfJailCards);
  const clampedRequestJail = Math.min(requestJailCards, partner.getOutOfJailCards);

  const hasAnySelection =
    offerProps.length > 0 ||
    requestProps.length > 0 ||
    clampedOfferCash > 0 ||
    clampedRequestCash > 0 ||
    clampedOfferJail > 0 ||
    clampedRequestJail > 0;

  const toggleProp = (
    list: number[],
    setter: React.Dispatch<React.SetStateAction<number[]>>,
    id: number,
  ) => {
    soundManager.playUiTick();
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
    setStatusNote(null);
  };

  const buildOffer = (): TradeOffer => ({
    id: `trade-${Date.now()}`,
    fromPlayerId: fromPlayer.id,
    toPlayerId: partner.id,
    offerCash: clampedOfferCash,
    offerPropertyIds: offerProps,
    offerJailCards: clampedOfferJail,
    requestCash: clampedRequestCash,
    requestPropertyIds: requestProps,
    requestJailCards: clampedRequestJail,
  });

  const handleSendOffer = () => {
    if (!hasAnySelection || botThinking) return;
    const offer = buildOffer();

    if (isOnline) {
      soundManager.playCardFlip();
      const { id: _ignored, ...payload } = offer;
      if (partner.isBot) {
        // Give the bot a natural thinking pause before sending the deal to the server
        setBotThinking(true);
        setStatusNote(null);
        const thinkMs = 1150 + Math.floor(Math.random() * 550);
        botThinkTimerRef.current = window.setTimeout(() => {
          setBotThinking(false);
          if (isCounterDraft && onCounterOnlineTrade) {
            onCounterOnlineTrade(payload);
            return;
          }
          if (onSendOnlineProposal) {
            onSendOnlineProposal(payload);
          }
          onClose();
        }, thinkMs);
        return;
      }
      if (isCounterDraft && onCounterOnlineTrade) {
        onCounterOnlineTrade(payload);
        // Server clears/replaces pendingTrade; do NOT call onClose() which would send REJECT_TRADE!
        return;
      } else if (onSendOnlineProposal) {
        onSendOnlineProposal(payload);
      }
      onClose();
      return;
    }

    if (partner.isBot) {
      // Realistic bot contemplation delay before accepting, countering, or rejecting
      soundManager.playCardFlip();
      setBotThinking(true);
      setStatusNote(null);
      const thinkMs = 1200 + Math.floor(Math.random() * 650);
      botThinkTimerRef.current = window.setTimeout(() => {
        setBotThinking(false);
        const decision = evaluateBotTradeResponse(state, offer);
        if (decision.action === 'accept') {
          onExecuteTrade(offer);
          onClose();
          return;
        }
        if (decision.action === 'counter') {
          soundManager.playCardFlip();
          const c = decision.counterOffer;
          setOfferProps(c.offerPropertyIds);
          setRequestProps(c.requestPropertyIds);
          setOfferCash(c.offerCash);
          setRequestCash(c.requestCash);
          setOfferJailCards(c.offerJailCards);
          setRequestJailCards(c.requestJailCards);
          setReviewer('me');
          setStage('review');
          setStatusNote(`${partner.name} countered — ${decision.reason}`);
          return;
        }
        soundManager.playUiTick();
        onLogBotRejection?.(offer, decision.reason);
        setStatusNote(`${partner.name} rejected — ${decision.reason}`);
      }, thinkMs);
      return;
    }

    // Human partner reviews the offer (or original player reviews a human counter-offer)
    soundManager.playCardFlip();
    const nextReviewer: SideActor = activeEditor === 'me' ? 'partner' : 'me';
    setReviewer(nextReviewer);
    setStage('review');
    setStatusNote(
      isCounterDraft
        ? `${activeEditor === 'me' ? fromPlayer.name : partner.name} sent a counter-offer`
        : null,
    );
  };

  const handleAccept = () => {
    if (isOnline && onAcceptOnlineTrade) {
      onAcceptOnlineTrade();
      // Server clears pendingTrade on accept; do NOT call onClose() which would send REJECT_TRADE!
      return;
    }
    const offer = buildOffer();
    onExecuteTrade(offer);
    onClose();
  };

  const handleStartCounter = () => {
    soundManager.playUiTick();
    setActiveEditor(reviewer);
    setIsCounterDraft(true);
    setStage('compose');
    setStatusNote(null);
  };

  const handleReject = () => {
    soundManager.playUiTick();
    if (isOnline && onRejectOnlineTrade) {
      onRejectOnlineTrade();
      return;
    }
    onClose();
  };

  const reviewerPlayer = reviewer === 'me' ? fromPlayer : partner;
  const editorPlayer = activeEditor === 'me' ? fromPlayer : partner;

  const headerLine = botThinking
    ? `${partner.name} is considering your offer...`
    : stage === 'review'
      ? statusNote ?? `${reviewerPlayer.name} to respond`
      : isCounterDraft
        ? `${editorPlayer.name} is countering`
        : `Trade with ${partner.name}`;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5"
      onClick={() => {
        if (!botThinking) onClose();
      }}
    >
      <div
        className="w-full max-w-2xl flex flex-col gap-3 animate-sheet-rise"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Minimal Floating Header Bar */}
        <div className="flex items-center justify-between gap-3 px-1">
          <div className="flex items-center gap-2 min-w-0">
            <ArrowLeftRight className="w-4 h-4 text-[#d98a4e] shrink-0" strokeWidth={1.6} />
            <h3 className="font-display text-base font-medium text-[#faf4ea] truncate">
              {headerLine}
            </h3>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {stage === 'compose' && !isCounterDraft && !incomingOffer && onSwitchPartner && (
              <button
                type="button"
                onClick={() => {
                  soundManager.playUiTick();
                  onSwitchPartner();
                }}
                className="px-2.5 py-1.5 rounded-lg text-xs text-[#b8a999] hover:text-[#faf4ea] hover:bg-[#f5efe6]/8 cursor-pointer transition-colors"
              >
                Change player
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-[#a69584] hover:text-[#faf4ea] hover:bg-[#f5efe6]/10 cursor-pointer transition-colors"
              aria-label="Close trade"
            >
              <X className="w-4 h-4" strokeWidth={1.6} />
            </button>
          </div>
        </div>

        {/* Two Side-by-Side Cards: Mine on the Left, Other Player on the Right */}
        <div className="grid grid-cols-2 gap-3 sm:gap-4">
          <TradePlayerCard
            player={fromPlayer}
            state={state}
            tradableSpaces={myTradable}
            selectedPropIds={offerProps}
            selectedCash={clampedOfferCash}
            selectedJailCards={clampedOfferJail}
            editable={stage === 'compose' && !botThinking}
            subtitle={stage === 'review' ? 'Gives' : 'Your card'}
            onToggleProp={(id) => toggleProp(offerProps, setOfferProps, id)}
            onChangeCash={(v) => {
              setOfferCash(v);
              setStatusNote(null);
            }}
            onToggleJail={() => {
              soundManager.playUiTick();
              setOfferJailCards((c) => (c >= fromPlayer.getOutOfJailCards ? 0 : c + 1));
              setStatusNote(null);
            }}
          />

          <TradePlayerCard
            player={partner}
            state={state}
            tradableSpaces={partnerTradable}
            selectedPropIds={requestProps}
            selectedCash={clampedRequestCash}
            selectedJailCards={clampedRequestJail}
            editable={stage === 'compose' && !botThinking}
            subtitle={stage === 'review' ? 'Gives' : 'Their card'}
            onToggleProp={(id) => toggleProp(requestProps, setRequestProps, id)}
            onChangeCash={(v) => {
              setRequestCash(v);
              setStatusNote(null);
            }}
            onToggleJail={() => {
              soundManager.playUiTick();
              setRequestJailCards((c) => (c >= partner.getOutOfJailCards ? 0 : c + 1));
              setStatusNote(null);
            }}
          />
        </div>

        {/* Bot Contemplation Banner */}
        {botThinking && (
          <div className="px-3.5 py-2.5 rounded-xl bg-[#221710] border border-[#c87d44]/45 flex items-center justify-center gap-2.5 text-xs text-[#f2cfa0] animate-sheet-rise">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#d98a4e] shrink-0" strokeWidth={2} />
            <span>{partner.name} is weighing the deal...</span>
          </div>
        )}

        {/* Quiet Inline Feedback (only on bot reject) */}
        {stage === 'compose' && !botThinking && statusNote && (
          <p className="text-xs text-[#e8a49c] px-1">{statusNote}</p>
        )}

        {/* Action Bar */}
        {stage === 'compose' ? (
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={botThinking}
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-[#221812] hover:bg-[#2d2018] disabled:opacity-40 border border-[#f5efe6]/10 text-xs font-medium text-[#d6c6b6] cursor-pointer disabled:cursor-not-allowed transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!hasAnySelection || botThinking}
              onClick={handleSendOffer}
              className="px-5 py-2.5 rounded-xl bg-[#f2e8da] hover:bg-[#faf4ea] disabled:bg-[#2d221b] disabled:text-[#7c6d5f] text-[#170f0a] text-xs font-semibold cursor-pointer disabled:cursor-not-allowed transition-colors"
            >
              {botThinking
                ? 'Waiting for reply...'
                : isCounterDraft
                  ? 'Send counter-offer'
                  : 'Send offer'}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={handleReject}
              className="py-2.5 px-3 rounded-xl bg-[#221812] hover:bg-[#321e1a] border border-[#f5efe6]/10 text-xs font-medium text-[#e8c2bd] cursor-pointer transition-colors"
            >
              Reject
            </button>
            <button
              type="button"
              onClick={handleStartCounter}
              className="py-2.5 px-3 rounded-xl bg-[#c47438] hover:bg-[#d48244] text-xs font-semibold text-[#170f0a] cursor-pointer transition-colors"
            >
              Counter
            </button>
            <button
              type="button"
              onClick={handleAccept}
              className="py-2.5 px-3 rounded-xl bg-[#236b44] hover:bg-[#2a7d50] text-xs font-semibold text-[#faf4ea] cursor-pointer transition-colors"
            >
              Accept
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
