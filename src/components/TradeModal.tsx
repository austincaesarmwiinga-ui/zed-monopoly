import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, Banknote, Check, KeyRound, X } from 'lucide-react';
import {
  COLOR_GROUP_META,
  JAIL_BAIL,
  ZAMBIA_BOARD,
  formatKwacha,
  getGroupSpaceIds,
} from '../data/zambiaBoard';
import { shouldBotAcceptTrade } from '../engine/botAI';
import { GameState, TradeOffer } from '../types/game';
import { soundManager } from '../utils/sound';
import { TokenPiece } from './TokenPiece';

interface TradeModalProps {
  state: GameState;
  onClose: () => void;
  onExecuteTrade: (offer: TradeOffer) => void;
}

const NOTE_DENOMINATIONS = [100, 500, 1000, 2000] as const;

export const TradeModal: React.FC<TradeModalProps> = ({ state, onClose, onExecuteTrade }) => {
  const fromPlayer = state.players[state.currentPlayerIndex];
  const partners = state.players.filter((p) => !p.bankrupt && p.id !== fromPlayer.id);

  const [partnerId, setPartnerId] = useState(partners[0]?.id ?? '');
  const [offerCash, setOfferCash] = useState(0);
  const [requestCash, setRequestCash] = useState(0);
  const [offerProps, setOfferProps] = useState<number[]>([]);
  const [requestProps, setRequestProps] = useState<number[]>([]);
  const [offerJailCards, setOfferJailCards] = useState(0);
  const [requestJailCards, setRequestJailCards] = useState(0);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [awaitingHumanConfirm, setAwaitingHumanConfirm] = useState<TradeOffer | null>(null);

  const partner = partners.find((p) => p.id === partnerId);

  const getPropertyTradeValue = (spaceId: number): number => {
    const sp = ZAMBIA_BOARD[spaceId];
    const prop = state.properties[spaceId];
    if (!sp) return 0;
    return prop?.mortgaged ? (sp.mortgageValue ?? 0) : (sp.price ?? 0);
  };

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

  const myPropsValue = useMemo(
    () => offerProps.reduce((sum, id) => sum + getPropertyTradeValue(id), 0),
    [offerProps, state.properties],
  );

  const partnerPropsValue = useMemo(
    () => requestProps.reduce((sum, id) => sum + getPropertyTradeValue(id), 0),
    [requestProps, state.properties],
  );

  const clampedOfferCash = Math.min(offerCash, fromPlayer.cash);
  const clampedRequestCash = partner ? Math.min(requestCash, partner.cash) : 0;
  const clampedOfferJail = Math.min(offerJailCards, fromPlayer.getOutOfJailCards);
  const clampedRequestJail = partner ? Math.min(requestJailCards, partner.getOutOfJailCards) : 0;

  const myTotalOffer = myPropsValue + clampedOfferCash + clampedOfferJail * JAIL_BAIL;
  const partnerTotalOffer = partnerPropsValue + clampedRequestCash + clampedRequestJail * JAIL_BAIL;
  const valueDiff = myTotalOffer - partnerTotalOffer;
  const combinedTotal = myTotalOffer + partnerTotalOffer;
  const mySharePct = combinedTotal > 0 ? Math.round((myTotalOffer / combinedTotal) * 100) : 50;

  const toggleDeed = (
    list: number[],
    setList: React.Dispatch<React.SetStateAction<number[]>>,
    id: number,
  ) => {
    soundManager.playCardFlip();
    setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
    setFeedback(null);
  };

  const toggleJailPass = (
    current: number,
    max: number,
    setter: React.Dispatch<React.SetStateAction<number>>,
  ) => {
    if (max <= 0) return;
    soundManager.playCardFlip();
    setter((cur) => (cur >= max ? 0 : cur + 1));
    setFeedback(null);
  };

  const addCashNote = (
    amount: number,
    maxCash: number,
    setter: React.Dispatch<React.SetStateAction<number>>,
  ) => {
    soundManager.playUiTick();
    setter((cur) => Math.min(maxCash, cur + amount));
    setFeedback(null);
  };

  const handleMatchMyCash = () => {
    soundManager.playUiTick();
    const gap = partnerTotalOffer - (myPropsValue + clampedOfferJail * JAIL_BAIL);
    setOfferCash(Math.max(0, Math.min(fromPlayer.cash, gap)));
    setFeedback(null);
  };

  const handleMatchPartnerCash = () => {
    if (!partner) return;
    soundManager.playUiTick();
    const gap = myTotalOffer - (partnerPropsValue + clampedRequestJail * JAIL_BAIL);
    setRequestCash(Math.max(0, Math.min(partner.cash, gap)));
    setFeedback(null);
  };

  const handlePropose = () => {
    if (!partner) return;
    if (
      clampedOfferCash === 0 &&
      clampedRequestCash === 0 &&
      offerProps.length === 0 &&
      requestProps.length === 0 &&
      clampedOfferJail === 0 &&
      clampedRequestJail === 0
    ) {
      setFeedback('Place at least one deed, Jail pass, or Kwacha stack onto the deal table.');
      return;
    }

    const offer: TradeOffer = {
      id: `trade-${Date.now()}`,
      fromPlayerId: fromPlayer.id,
      toPlayerId: partner.id,
      offerCash: clampedOfferCash,
      offerPropertyIds: offerProps,
      offerJailCards: clampedOfferJail,
      requestCash: clampedRequestCash,
      requestPropertyIds: requestProps,
      requestJailCards: clampedRequestJail,
    };

    if (partner.isBot) {
      if (shouldBotAcceptTrade(state, offer)) {
        onExecuteTrade(offer);
        onClose();
      } else {
        soundManager.playUiTick();
        setFeedback(
          `${partner.name} declined the offer — add Kwacha notes or another deed to close the gap.`,
        );
      }
    } else {
      soundManager.playCardFlip();
      setAwaitingHumanConfirm(offer);
    }
  };

  if (!partner) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-2.5 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-[#201610] border border-[#c87d44]/40 rounded-2xl shadow-[0_28px_68px_rgba(0,0,0,0.75)] w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden animate-sheet-rise"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mukwa Boardroom Header + Partner Selector */}
        <div className="bg-[#160f0a] border-b border-[#f5efe6]/10 px-4 sm:px-5 py-3 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#2a1d14] border border-[#c87d44]/45 flex items-center justify-center text-[#e6be8a]">
              <ArrowLeftRight className="w-4 h-4" strokeWidth={1.7} />
            </div>
            <div>
              <h3 className="font-display font-semibold text-base text-[#faf4ea] leading-tight">
                Deal table
              </h3>
              <p className="text-[11px] text-[#9c8c7c]">
                Tap linen deeds, passes, or Kwacha notes to place them on the table
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {!awaitingHumanConfirm && (
              <div className="flex items-center gap-1.5 flex-wrap">
                {partners.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => {
                      soundManager.playUiTick();
                      setPartnerId(p.id);
                      setRequestProps([]);
                      setRequestCash(0);
                      setRequestJailCards(0);
                      setFeedback(null);
                    }}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer inline-flex items-center gap-1.5 transition-colors ${
                      partnerId === p.id
                        ? 'bg-[#332318] text-[#faf4ea] border-[#d98a4e]'
                        : 'bg-[#1d140f] text-[#b8a999] border-[#f5efe6]/10 hover:border-[#f5efe6]/20'
                    }`}
                  >
                    <TokenPiece tokenId={p.token.id} size="xs" />
                    <span
                      className="w-2 h-2 rounded-full border border-white/25"
                      style={{ backgroundColor: p.token.color }}
                    />
                    <span>{p.name}</span>
                  </button>
                ))}
              </div>
            )}

            <button
              onClick={onClose}
              className="p-1.5 text-[#a69584] hover:text-[#f5efe6] hover:bg-[#f5efe6]/10 rounded-lg cursor-pointer transition-colors"
              aria-label="Close"
            >
              <X className="w-4.5 h-4.5" strokeWidth={1.6} />
            </button>
          </div>
        </div>

        {awaitingHumanConfirm ? (
          /* ================= PASS-TO-CONFIRM TABLET REVIEW ================= */
          <div className="p-5 space-y-4 overflow-y-auto thin-scroll">
            <p className="text-sm text-[#e8d9c8]">
              Pass the table to <span className="font-semibold text-[#faf4ea]">{partner.name}</span> to sign off:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl bg-[#16100b] border border-[#c87d44]/30 p-3.5 space-y-1.5">
                <p className="font-medium text-[#a69584]">{fromPlayer.name} slides across</p>
                {awaitingHumanConfirm.offerCash > 0 && (
                  <p className="font-mono-num font-semibold text-[#6ed198]">
                    Kwacha notes · {formatKwacha(awaitingHumanConfirm.offerCash)}
                  </p>
                )}
                {awaitingHumanConfirm.offerJailCards > 0 && (
                  <p className="text-[#f2cfa0] flex justify-between">
                    <span>Get Out of Jail Free ×{awaitingHumanConfirm.offerJailCards}</span>
                    <span className="font-mono-num">
                      {formatKwacha(awaitingHumanConfirm.offerJailCards * JAIL_BAIL)}
                    </span>
                  </p>
                )}
                {awaitingHumanConfirm.offerPropertyIds.map((id) => (
                  <p key={id} className="text-[#f5efe6] flex justify-between gap-2">
                    <span>{ZAMBIA_BOARD[id].shortName}</span>
                    <span className="font-mono-num text-[#b8a999]">
                      {formatKwacha(getPropertyTradeValue(id))}
                    </span>
                  </p>
                ))}
                <p className="pt-2 mt-2 border-t border-[#f5efe6]/10 flex justify-between font-semibold text-[#f2cfa0]">
                  <span>Total offered</span>
                  <span className="font-mono-num">{formatKwacha(myTotalOffer)}</span>
                </p>
              </div>

              <div className="rounded-xl bg-[#16100b] border border-[#c87d44]/30 p-3.5 space-y-1.5">
                <p className="font-medium text-[#a69584]">{partner.name} slides back</p>
                {awaitingHumanConfirm.requestCash > 0 && (
                  <p className="font-mono-num font-semibold text-[#6ed198]">
                    Kwacha notes · {formatKwacha(awaitingHumanConfirm.requestCash)}
                  </p>
                )}
                {awaitingHumanConfirm.requestJailCards > 0 && (
                  <p className="text-[#f2cfa0] flex justify-between">
                    <span>Get Out of Jail Free ×{awaitingHumanConfirm.requestJailCards}</span>
                    <span className="font-mono-num">
                      {formatKwacha(awaitingHumanConfirm.requestJailCards * JAIL_BAIL)}
                    </span>
                  </p>
                )}
                {awaitingHumanConfirm.requestPropertyIds.map((id) => (
                  <p key={id} className="text-[#f5efe6] flex justify-between gap-2">
                    <span>{ZAMBIA_BOARD[id].shortName}</span>
                    <span className="font-mono-num text-[#b8a999]">
                      {formatKwacha(getPropertyTradeValue(id))}
                    </span>
                  </p>
                ))}
                <p className="pt-2 mt-2 border-t border-[#f5efe6]/10 flex justify-between font-semibold text-[#f2cfa0]">
                  <span>Total returned</span>
                  <span className="font-mono-num">{formatKwacha(partnerTotalOffer)}</span>
                </p>
              </div>
            </div>

            <div className="flex gap-2.5">
              <button
                onClick={() => {
                  onExecuteTrade(awaitingHumanConfirm);
                  onClose();
                }}
                className="flex-1 py-2.5 bg-[#236b44] hover:bg-[#2a7d50] text-[#faf4ea] font-semibold text-sm rounded-xl cursor-pointer transition-colors"
              >
                Seal deal
              </button>
              <button
                onClick={() => setAwaitingHumanConfirm(null)}
                className="flex-1 py-2.5 bg-[#2e2018] hover:bg-[#3b291f] text-[#e8d9c8] font-medium text-sm rounded-xl border border-[#f5efe6]/12 cursor-pointer transition-colors"
              >
                Decline
              </button>
            </div>
          </div>
        ) : (
          /* ================= TACTILE DEAL TABLE ================= */
          <div className="flex-1 overflow-y-auto thin-scroll p-3.5 sm:p-4 space-y-3.5">
            {/* CENTER LIVE EXCHANGE TRAY + BRASS FAIRNESS SCALE */}
            <div className="rounded-xl bg-[#161e19] border border-[#3a614a]/50 p-3 shadow-[inset_0_2px_10px_rgba(0,0,0,0.45)] space-y-2.5">
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2.5">
                {/* Left Tray Summary */}
                <div className="min-w-0">
                  <div className="flex items-center justify-between gap-1 text-[11px]">
                    <span className="text-[#a9c7b4] truncate">{fromPlayer.name} offers</span>
                    <span className="font-mono-num font-semibold text-[#f2cfa0] shrink-0">
                      {formatKwacha(myTotalOffer)}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1 mt-1.5 min-h-[22px]">
                    {clampedOfferCash > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-[#1d3b2b] border border-[#4fb87d]/45 font-mono-num text-[10px] font-semibold text-[#8be3b0]">
                        {formatKwacha(clampedOfferCash)}
                      </span>
                    )}
                    {clampedOfferJail > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-[#362516] border border-[#d99b52]/55 text-[10px] font-medium text-[#f2cfa0] inline-flex items-center gap-1">
                        <KeyRound className="w-2.5 h-2.5" /> Jail ×{clampedOfferJail}
                      </span>
                    )}
                    {offerProps.map((id) => {
                      const sp = ZAMBIA_BOARD[id];
                      const hex = sp.colorGroup ? COLOR_GROUP_META[sp.colorGroup].hex : '#94a3b8';
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => toggleDeed(offerProps, setOfferProps, id)}
                          className="px-1.5 py-0.5 rounded bg-[#f3ecdf] text-[#1f1610] text-[10px] font-semibold inline-flex items-center gap-1 border border-black/25 cursor-pointer hover:brightness-95"
                          title="Tap to remove from deal"
                        >
                          <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: hex }} />
                          <span>{sp.shortName}</span>
                        </button>
                      );
                    })}
                    {myTotalOffer === 0 && (
                      <span className="text-[10px] text-[#73917f]">Tap deeds or notes below</span>
                    )}
                  </div>
                </div>

                {/* Center Exchange Pivot */}
                <div className="w-7 h-7 rounded-full bg-[#241912] border border-[#c87d44]/50 flex items-center justify-center text-[#e6be8a] shrink-0">
                  <ArrowLeftRight className="w-3.5 h-3.5" strokeWidth={1.8} />
                </div>

                {/* Right Tray Summary */}
                <div className="min-w-0">
                  <div className="flex items-center justify-between gap-1 text-[11px]">
                    <span className="text-[#a9c7b4] truncate">{partner.name} gives</span>
                    <span className="font-mono-num font-semibold text-[#f2cfa0] shrink-0">
                      {formatKwacha(partnerTotalOffer)}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1 mt-1.5 min-h-[22px]">
                    {clampedRequestCash > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-[#1d3b2b] border border-[#4fb87d]/45 font-mono-num text-[10px] font-semibold text-[#8be3b0]">
                        {formatKwacha(clampedRequestCash)}
                      </span>
                    )}
                    {clampedRequestJail > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-[#362516] border border-[#d99b52]/55 text-[10px] font-medium text-[#f2cfa0] inline-flex items-center gap-1">
                        <KeyRound className="w-2.5 h-2.5" /> Jail ×{clampedRequestJail}
                      </span>
                    )}
                    {requestProps.map((id) => {
                      const sp = ZAMBIA_BOARD[id];
                      const hex = sp.colorGroup ? COLOR_GROUP_META[sp.colorGroup].hex : '#94a3b8';
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => toggleDeed(requestProps, setRequestProps, id)}
                          className="px-1.5 py-0.5 rounded bg-[#f3ecdf] text-[#1f1610] text-[10px] font-semibold inline-flex items-center gap-1 border border-black/25 cursor-pointer hover:brightness-95"
                          title="Tap to remove from deal"
                        >
                          <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: hex }} />
                          <span>{sp.shortName}</span>
                        </button>
                      );
                    })}
                    {partnerTotalOffer === 0 && (
                      <span className="text-[10px] text-[#73917f]">Tap deeds or notes below</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Brass Fairness Scale Bar */}
              <div className="pt-1 border-t border-[#f5efe6]/10 space-y-1">
                <div className="h-1.5 w-full rounded-full bg-[#0f1612] overflow-hidden flex border border-[#f5efe6]/8">
                  <div
                    className="h-full bg-[#c47438] transition-[width] duration-250"
                    style={{ width: `${mySharePct}%` }}
                  />
                  <div className="h-full flex-1 bg-[#3f8f63]" />
                </div>
                <div className="flex items-center justify-between text-[10.5px]">
                  <span className="text-[#8cb09a]">Deal scale</span>
                  <span
                    className={`font-mono-num font-semibold ${
                      combinedTotal === 0
                        ? 'text-[#8cb09a]'
                        : valueDiff === 0
                          ? 'text-[#6ed198]'
                          : valueDiff > 0
                            ? 'text-[#f2cfa0]'
                            : 'text-[#f09e97]'
                    }`}
                  >
                    {combinedTotal === 0
                      ? 'Empty table'
                      : valueDiff === 0
                        ? 'Even deal'
                        : valueDiff > 0
                          ? `${fromPlayer.name} +${formatKwacha(valueDiff)} ahead`
                          : `${partner.name} +${formatKwacha(Math.abs(valueDiff))} ahead`}
                  </span>
                </div>
              </div>
            </div>

            {/* ================= TWO SIDE-BY-SIDE INTERACTIVE ASSET SHELVES ================= */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {/* YOUR ASSETS SHELF */}
              <div className="rounded-xl bg-[#18100b] border border-[#f5efe6]/10 p-3 flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#f5efe6] flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-2.5 rounded-full border border-white/30"
                      style={{ backgroundColor: fromPlayer.token.color }}
                    />
                    {fromPlayer.name}&apos;s hand
                  </span>
                  <span className="font-mono-num text-xs text-[#e6c391]">
                    {formatKwacha(fromPlayer.cash)}
                  </span>
                </div>

                {/* Tactile Kwacha Banknote Chips + Copper Range Slider */}
                <div className="rounded-lg bg-[#221710] border border-[#f5efe6]/8 p-2.5 space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[#a69584] flex items-center gap-1">
                      <Banknote className="w-3.5 h-3.5 text-[#6ed198]" strokeWidth={1.6} />
                      Kwacha stack
                    </span>
                    <span className="font-mono-num font-semibold text-[#6ed198]">
                      {formatKwacha(clampedOfferCash)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={fromPlayer.cash}
                    step={100}
                    value={clampedOfferCash}
                    onChange={(e) => {
                      setOfferCash(Number(e.target.value));
                      setFeedback(null);
                    }}
                    className="w-full h-1.5 accent-[#c47438] cursor-pointer"
                    aria-label="Your Kwacha cash offer"
                  />
                  <div className="flex flex-wrap gap-1">
                    {NOTE_DENOMINATIONS.map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => addCashNote(amt, fromPlayer.cash, setOfferCash)}
                        disabled={clampedOfferCash >= fromPlayer.cash}
                        className="px-2 py-1 rounded bg-[#1b2b22] hover:bg-[#23382c] disabled:opacity-35 border border-[#4fb87d]/30 font-mono-num text-[10px] font-semibold text-[#9be0b7] cursor-pointer transition-colors"
                      >
                        +{formatKwacha(amt)}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={handleMatchMyCash}
                      className="px-2 py-1 rounded bg-[#2d2116] hover:bg-[#3d2d1d] border border-[#c87d44]/45 text-[10px] font-medium text-[#f2cfa0] cursor-pointer transition-colors"
                    >
                      Match
                    </button>
                    {clampedOfferCash > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          soundManager.playUiTick();
                          setOfferCash(0);
                        }}
                        className="px-1.5 py-1 rounded text-[10px] text-[#9c8c7c] hover:text-[#f5efe6] cursor-pointer"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>

                {/* Tappable Mini Linen Deed Cards + Jail Pass */}
                <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto thin-scroll pr-0.5">
                  {fromPlayer.getOutOfJailCards > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        toggleJailPass(
                          clampedOfferJail,
                          fromPlayer.getOutOfJailCards,
                          setOfferJailCards,
                        )
                      }
                      className={`text-left linen-tile rounded-lg p-1.5 border transition-[transform,box-shadow,border-color] duration-150 cursor-pointer text-[#1f1610] ${
                        clampedOfferJail > 0
                          ? 'border-[#d98a4e] ring-2 ring-[#d98a4e]/60 -translate-y-0.5 shadow-md'
                          : 'border-[#3a2b20]/60 opacity-85 hover:opacity-100'
                      }`}
                    >
                      <div className="rounded bg-[#241912] text-[#f2cfa0] px-2 py-1 flex items-center justify-between text-[10px] font-semibold">
                        <span className="inline-flex items-center gap-1">
                          <KeyRound className="w-3 h-3" /> Jail Pass
                        </span>
                        {clampedOfferJail > 0 && <Check className="w-3 h-3 text-[#6ed198]" />}
                      </div>
                      <div className="flex items-center justify-between px-1 pt-1.5 text-[10px]">
                        <span className="text-[#5e4733]">
                          {clampedOfferJail}/{fromPlayer.getOutOfJailCards} on table
                        </span>
                        <span className="font-mono-num font-semibold text-[#1f1610]">
                          {formatKwacha(JAIL_BAIL)}
                        </span>
                      </div>
                    </button>
                  )}

                  {myTradable.map((sp) => {
                    const val = getPropertyTradeValue(sp.id);
                    const mortgaged = state.properties[sp.id]?.mortgaged;
                    const colorMeta = sp.colorGroup ? COLOR_GROUP_META[sp.colorGroup] : null;
                    const selected = offerProps.includes(sp.id);
                    return (
                      <button
                        key={sp.id}
                        type="button"
                        onClick={() => toggleDeed(offerProps, setOfferProps, sp.id)}
                        className={`text-left linen-tile rounded-lg p-1.5 border transition-[transform,box-shadow,border-color] duration-150 cursor-pointer text-[#1f1610] ${
                          selected
                            ? 'border-[#d98a4e] ring-2 ring-[#d98a4e]/60 -translate-y-0.5 shadow-md'
                            : 'border-[#3a2b20]/60 opacity-85 hover:opacity-100'
                        }`}
                      >
                        <div
                          className="rounded px-2 py-1 flex items-center justify-between gap-1 text-[10px] font-semibold border border-black/15"
                          style={{
                            backgroundColor: colorMeta ? colorMeta.hex : '#ded4c2',
                            color: colorMeta ? colorMeta.textHex : '#1f1610',
                          }}
                        >
                          <span className="truncate">{sp.shortName}</span>
                          {selected && <Check className="w-3 h-3 shrink-0" />}
                        </div>
                        <div className="flex items-center justify-between px-1 pt-1.5 text-[10px]">
                          <span className="text-[#5e4733] truncate">
                            {mortgaged ? 'Mortgaged' : selected ? 'On table' : sp.province ?? 'Deed'}
                          </span>
                          <span className="font-mono-num font-semibold text-[#1f1610] shrink-0">
                            {formatKwacha(val)}
                          </span>
                        </div>
                      </button>
                    );
                  })}

                  {myTradable.length === 0 && fromPlayer.getOutOfJailCards === 0 && (
                    <p className="col-span-2 text-xs text-[#827162] py-4 text-center">
                      No tradable deeds or passes
                    </p>
                  )}
                </div>
              </div>

              {/* PARTNER ASSETS SHELF */}
              <div className="rounded-xl bg-[#18100b] border border-[#f5efe6]/10 p-3 flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#f5efe6] flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-2.5 rounded-full border border-white/30"
                      style={{ backgroundColor: partner.token.color }}
                    />
                    {partner.name}&apos;s hand
                  </span>
                  <span className="font-mono-num text-xs text-[#e6c391]">
                    {formatKwacha(partner.cash)}
                  </span>
                </div>

                {/* Tactile Kwacha Banknote Chips + Copper Range Slider */}
                <div className="rounded-lg bg-[#221710] border border-[#f5efe6]/8 p-2.5 space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[#a69584] flex items-center gap-1">
                      <Banknote className="w-3.5 h-3.5 text-[#6ed198]" strokeWidth={1.6} />
                      Kwacha stack
                    </span>
                    <span className="font-mono-num font-semibold text-[#6ed198]">
                      {formatKwacha(clampedRequestCash)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={partner.cash}
                    step={100}
                    value={clampedRequestCash}
                    onChange={(e) => {
                      setRequestCash(Number(e.target.value));
                      setFeedback(null);
                    }}
                    className="w-full h-1.5 accent-[#c47438] cursor-pointer"
                    aria-label="Partner Kwacha cash request"
                  />
                  <div className="flex flex-wrap gap-1">
                    {NOTE_DENOMINATIONS.map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => addCashNote(amt, partner.cash, setRequestCash)}
                        disabled={clampedRequestCash >= partner.cash}
                        className="px-2 py-1 rounded bg-[#1b2b22] hover:bg-[#23382c] disabled:opacity-35 border border-[#4fb87d]/30 font-mono-num text-[10px] font-semibold text-[#9be0b7] cursor-pointer transition-colors"
                      >
                        +{formatKwacha(amt)}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={handleMatchPartnerCash}
                      className="px-2 py-1 rounded bg-[#2d2116] hover:bg-[#3d2d1d] border border-[#c87d44]/45 text-[10px] font-medium text-[#f2cfa0] cursor-pointer transition-colors"
                    >
                      Match
                    </button>
                    {clampedRequestCash > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          soundManager.playUiTick();
                          setRequestCash(0);
                        }}
                        className="px-1.5 py-1 rounded text-[10px] text-[#9c8c7c] hover:text-[#f5efe6] cursor-pointer"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>

                {/* Partner Tappable Mini Linen Deed Cards + Jail Pass */}
                <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto thin-scroll pr-0.5">
                  {partner.getOutOfJailCards > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        toggleJailPass(
                          clampedRequestJail,
                          partner.getOutOfJailCards,
                          setRequestJailCards,
                        )
                      }
                      className={`text-left linen-tile rounded-lg p-1.5 border transition-[transform,box-shadow,border-color] duration-150 cursor-pointer text-[#1f1610] ${
                        clampedRequestJail > 0
                          ? 'border-[#d98a4e] ring-2 ring-[#d98a4e]/60 -translate-y-0.5 shadow-md'
                          : 'border-[#3a2b20]/60 opacity-85 hover:opacity-100'
                      }`}
                    >
                      <div className="rounded bg-[#241912] text-[#f2cfa0] px-2 py-1 flex items-center justify-between text-[10px] font-semibold">
                        <span className="inline-flex items-center gap-1">
                          <KeyRound className="w-3 h-3" /> Jail Pass
                        </span>
                        {clampedRequestJail > 0 && <Check className="w-3 h-3 text-[#6ed198]" />}
                      </div>
                      <div className="flex items-center justify-between px-1 pt-1.5 text-[10px]">
                        <span className="text-[#5e4733]">
                          {clampedRequestJail}/{partner.getOutOfJailCards} on table
                        </span>
                        <span className="font-mono-num font-semibold text-[#1f1610]">
                          {formatKwacha(JAIL_BAIL)}
                        </span>
                      </div>
                    </button>
                  )}

                  {partnerTradable.map((sp) => {
                    const val = getPropertyTradeValue(sp.id);
                    const mortgaged = state.properties[sp.id]?.mortgaged;
                    const colorMeta = sp.colorGroup ? COLOR_GROUP_META[sp.colorGroup] : null;
                    const selected = requestProps.includes(sp.id);
                    return (
                      <button
                        key={sp.id}
                        type="button"
                        onClick={() => toggleDeed(requestProps, setRequestProps, sp.id)}
                        className={`text-left linen-tile rounded-lg p-1.5 border transition-[transform,box-shadow,border-color] duration-150 cursor-pointer text-[#1f1610] ${
                          selected
                            ? 'border-[#d98a4e] ring-2 ring-[#d98a4e]/60 -translate-y-0.5 shadow-md'
                            : 'border-[#3a2b20]/60 opacity-85 hover:opacity-100'
                        }`}
                      >
                        <div
                          className="rounded px-2 py-1 flex items-center justify-between gap-1 text-[10px] font-semibold border border-black/15"
                          style={{
                            backgroundColor: colorMeta ? colorMeta.hex : '#ded4c2',
                            color: colorMeta ? colorMeta.textHex : '#1f1610',
                          }}
                        >
                          <span className="truncate">{sp.shortName}</span>
                          {selected && <Check className="w-3 h-3 shrink-0" />}
                        </div>
                        <div className="flex items-center justify-between px-1 pt-1.5 text-[10px]">
                          <span className="text-[#5e4733] truncate">
                            {mortgaged ? 'Mortgaged' : selected ? 'On table' : sp.province ?? 'Deed'}
                          </span>
                          <span className="font-mono-num font-semibold text-[#1f1610] shrink-0">
                            {formatKwacha(val)}
                          </span>
                        </div>
                      </button>
                    );
                  })}

                  {partnerTradable.length === 0 && partner.getOutOfJailCards === 0 && (
                    <p className="col-span-2 text-xs text-[#827162] py-4 text-center">
                      No tradable deeds or passes
                    </p>
                  )}
                </div>
              </div>
            </div>

            {feedback && (
              <div className="text-xs text-[#f0b4ae] bg-[#3b1916] border border-[#b8463e]/45 rounded-xl px-3.5 py-2.5">
                {feedback}
              </div>
            )}

            <button
              onClick={handlePropose}
              className="w-full py-3 bg-[#c47438] hover:bg-[#d48244] active:scale-[0.99] text-[#170f0a] font-semibold text-sm rounded-xl shadow-[0_8px_22px_rgba(0,0,0,0.45)] cursor-pointer transition-[background-color,transform] duration-150"
            >
              Propose deal to {partner.name}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
