import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, X } from 'lucide-react';
import { COLOR_GROUP_META, ZAMBIA_BOARD, formatKwacha, getGroupSpaceIds } from '../data/zambiaBoard';
import { shouldBotAcceptTrade } from '../engine/botAI';
import { GameState, TradeOffer } from '../types/game';
import { TokenPiece } from './TokenPiece';

interface TradeModalProps {
  state: GameState;
  onClose: () => void;
  onExecuteTrade: (offer: TradeOffer) => void;
}

export const TradeModal: React.FC<TradeModalProps> = ({ state, onClose, onExecuteTrade }) => {
  const fromPlayer = state.players[state.currentPlayerIndex];
  const partners = state.players.filter((p) => !p.bankrupt && p.id !== fromPlayer.id);

  const [partnerId, setPartnerId] = useState(partners[0]?.id ?? '');
  const [offerCash, setOfferCash] = useState(0);
  const [requestCash, setRequestCash] = useState(0);
  const [offerProps, setOfferProps] = useState<number[]>([]);
  const [requestProps, setRequestProps] = useState<number[]>([]);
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
  const myTotalOffer = myPropsValue + clampedOfferCash;
  const partnerTotalOffer = partnerPropsValue + clampedRequestCash;
  const valueDiff = myTotalOffer - partnerTotalOffer;

  const toggleId = (
    list: number[],
    setList: React.Dispatch<React.SetStateAction<number[]>>,
    id: number,
  ) => {
    setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
    setFeedback(null);
  };

  const handleMatchMyCash = () => {
    const gap = partnerTotalOffer - myPropsValue;
    setOfferCash(Math.max(0, Math.min(fromPlayer.cash, gap)));
    setFeedback(null);
  };

  const handleMatchPartnerCash = () => {
    if (!partner) return;
    const gap = myTotalOffer - partnerPropsValue;
    setRequestCash(Math.max(0, Math.min(partner.cash, gap)));
    setFeedback(null);
  };

  const handlePropose = () => {
    if (!partner) return;
    if (
      clampedOfferCash === 0 &&
      clampedRequestCash === 0 &&
      offerProps.length === 0 &&
      requestProps.length === 0
    ) {
      setFeedback('Add Kwacha or at least one property to propose a trade.');
      return;
    }

    const offer: TradeOffer = {
      id: `trade-${Date.now()}`,
      fromPlayerId: fromPlayer.id,
      toPlayerId: partner.id,
      offerCash: clampedOfferCash,
      offerPropertyIds: offerProps,
      offerJailCards: 0,
      requestCash: clampedRequestCash,
      requestPropertyIds: requestProps,
      requestJailCards: 0,
    };

    if (partner.isBot) {
      if (shouldBotAcceptTrade(state, offer)) {
        onExecuteTrade(offer);
        onClose();
      } else {
        setFeedback(
          `${partner.name} declined — try adding Kwacha or balancing the deeds offered.`,
        );
      }
    } else {
      setAwaitingHumanConfirm(offer);
    }
  };

  if (!partner) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-[#241912] border border-[#c87d44]/35 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden animate-sheet-rise"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-[#1b120d] border-b border-[#f5efe6]/10 px-5 py-3.5 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ArrowLeftRight className="w-4 h-4 text-[#d98a4e]" strokeWidth={1.6} />
            <h3 className="font-display font-semibold text-base text-[#f5efe6]">Propose trade</h3>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-[#a69584] hover:text-[#f5efe6] hover:bg-[#f5efe6]/10 rounded-lg cursor-pointer transition-colors"
            aria-label="Close"
          >
            <X className="w-4.5 h-4.5" strokeWidth={1.6} />
          </button>
        </div>

        {awaitingHumanConfirm ? (
          <div className="p-5 space-y-4">
            <p className="text-sm text-[#e8d9c8]">
              Pass to <span className="font-semibold text-[#f5efe6]">{partner.name}</span> to confirm:
            </p>
            <div className="grid grid-cols-2 gap-3 text-xs bg-[#1b130e] border border-[#f5efe6]/10 rounded-xl p-3.5">
              <div className="space-y-1">
                <p className="font-medium text-[#9c8c7c] mb-1.5">{fromPlayer.name} offers</p>
                {awaitingHumanConfirm.offerCash > 0 && (
                  <p className="font-mono-num font-semibold text-[#6ed198]">
                    Cash · {formatKwacha(awaitingHumanConfirm.offerCash)}
                  </p>
                )}
                {awaitingHumanConfirm.offerPropertyIds.map((id) => (
                  <p key={id} className="text-[#f5efe6] flex justify-between gap-2">
                    <span>· {ZAMBIA_BOARD[id].shortName}</span>
                    <span className="font-mono-num text-[#b8a999]">
                      {formatKwacha(getPropertyTradeValue(id))}
                    </span>
                  </p>
                ))}
                <p className="pt-1.5 mt-1.5 border-t border-[#f5efe6]/10 flex justify-between font-semibold text-[#e8c693]">
                  <span>Total</span>
                  <span className="font-mono-num">{formatKwacha(myTotalOffer)}</span>
                </p>
              </div>
              <div className="space-y-1">
                <p className="font-medium text-[#9c8c7c] mb-1.5">{partner.name} gives</p>
                {awaitingHumanConfirm.requestCash > 0 && (
                  <p className="font-mono-num font-semibold text-[#6ed198]">
                    Cash · {formatKwacha(awaitingHumanConfirm.requestCash)}
                  </p>
                )}
                {awaitingHumanConfirm.requestPropertyIds.map((id) => (
                  <p key={id} className="text-[#f5efe6] flex justify-between gap-2">
                    <span>· {ZAMBIA_BOARD[id].shortName}</span>
                    <span className="font-mono-num text-[#b8a999]">
                      {formatKwacha(getPropertyTradeValue(id))}
                    </span>
                  </p>
                ))}
                <p className="pt-1.5 mt-1.5 border-t border-[#f5efe6]/10 flex justify-between font-semibold text-[#e8c693]">
                  <span>Total</span>
                  <span className="font-mono-num">{formatKwacha(partnerTotalOffer)}</span>
                </p>
              </div>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => {
                  onExecuteTrade(awaitingHumanConfirm);
                  onClose();
                }}
                className="flex-1 py-2.5 bg-[#236b44] hover:bg-[#2a7d50] text-[#faf4ea] font-semibold text-sm rounded-lg cursor-pointer transition-colors"
              >
                Accept trade
              </button>
              <button
                onClick={() => setAwaitingHumanConfirm(null)}
                className="flex-1 py-2.5 bg-[#2e2018] hover:bg-[#3b291f] text-[#e8d9c8] font-medium text-sm rounded-lg border border-[#f5efe6]/12 cursor-pointer transition-colors"
              >
                Decline
              </button>
            </div>
          </div>
        ) : (
          <div className="p-4 sm:p-5 overflow-y-auto thin-scroll space-y-4">
            {/* Partner Selector */}
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs text-[#a69584]">Trade with</span>
              <div className="flex flex-wrap gap-1.5">
                {partners.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => {
                      setPartnerId(p.id);
                      setRequestProps([]);
                      setRequestCash(0);
                      setFeedback(null);
                    }}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer inline-flex items-center gap-1.5 transition-colors ${
                      partnerId === p.id
                        ? 'bg-[#332318] text-[#f5efe6] border-[#c87d44]'
                        : 'bg-[#1b130e] text-[#b8a999] border-[#f5efe6]/10 hover:border-[#f5efe6]/20'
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
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {/* YOUR OFFER BOX */}
              <div className="border border-[#f5efe6]/10 rounded-xl p-3 bg-[#1b130e] flex flex-col gap-2.5">
                <p className="text-xs font-medium text-[#e8d9c8] flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 truncate">
                    <span
                      className="w-2 h-2 rounded-full border border-white/25 shrink-0"
                      style={{ backgroundColor: fromPlayer.token.color }}
                    />
                    <span className="truncate">{fromPlayer.name} offers</span>
                  </span>
                  <span className="font-mono-num text-[#e6c391] shrink-0">
                    {formatKwacha(fromPlayer.cash)}
                  </span>
                </p>

                {/* Kwacha Cash Input + Quick Chips */}
                <div className="space-y-1.5">
                  <label className="text-[11px] text-[#9c8c7c]">Cash (K)</label>
                  <input
                    type="number"
                    min={0}
                    max={fromPlayer.cash}
                    step={100}
                    value={offerCash}
                    onChange={(e) => {
                      setOfferCash(Math.max(0, Math.min(fromPlayer.cash, Number(e.target.value))));
                      setFeedback(null);
                    }}
                    className="w-full px-2.5 py-1.5 font-mono-num text-sm font-semibold bg-[#241912] text-[#f5efe6] border border-[#f5efe6]/12 rounded-lg focus:outline-none focus:border-[#c87d44]"
                  />
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      onClick={() => setOfferCash((v) => Math.min(fromPlayer.cash, v + 500))}
                      className="px-2 py-0.5 rounded bg-[#281d15] hover:bg-[#36261b] border border-[#f5efe6]/10 font-mono-num text-[10px] text-[#e8d9c8] cursor-pointer"
                    >
                      +K500
                    </button>
                    <button
                      type="button"
                      onClick={() => setOfferCash((v) => Math.min(fromPlayer.cash, v + 1000))}
                      className="px-2 py-0.5 rounded bg-[#281d15] hover:bg-[#36261b] border border-[#f5efe6]/10 font-mono-num text-[10px] text-[#e8d9c8] cursor-pointer"
                    >
                      +K1,000
                    </button>
                    <button
                      type="button"
                      onClick={handleMatchMyCash}
                      className="px-2 py-0.5 rounded bg-[#2d2116] hover:bg-[#3d2d1d] border border-[#c87d44]/40 text-[10px] text-[#e8be8c] cursor-pointer"
                    >
                      Match value
                    </button>
                    {offerCash > 0 && (
                      <button
                        type="button"
                        onClick={() => setOfferCash(0)}
                        className="px-2 py-0.5 rounded bg-transparent hover:bg-[#f5efe6]/8 text-[10px] text-[#9c8c7c] cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>

                {/* Tradable Properties with Amounts */}
                <div className="space-y-1 max-h-40 overflow-y-auto thin-scroll flex-1">
                  {myTradable.length === 0 ? (
                    <p className="text-xs text-[#827162] py-1">No tradable deeds</p>
                  ) : (
                    myTradable.map((sp) => {
                      const val = getPropertyTradeValue(sp.id);
                      const mortgaged = state.properties[sp.id]?.mortgaged;
                      const checked = offerProps.includes(sp.id);
                      return (
                        <label
                          key={sp.id}
                          className={`flex items-center justify-between gap-2 text-xs rounded-lg px-2.5 py-1.5 cursor-pointer border transition-colors ${
                            checked
                              ? 'bg-[#2f2218] border-[#c87d44]/65 text-[#faf4ea]'
                              : 'bg-[#241912] border-[#f5efe6]/8 text-[#e2d4c5] hover:border-[#c87d44]/35'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleId(offerProps, setOfferProps, sp.id)}
                              className="accent-[#c87d44] shrink-0"
                            />
                            {sp.colorGroup && (
                              <span
                                className="w-2.5 h-2.5 rounded-[2px] shrink-0"
                                style={{ backgroundColor: COLOR_GROUP_META[sp.colorGroup].hex }}
                              />
                            )}
                            <span className="truncate">{sp.shortName}</span>
                          </span>
                          <span className="font-mono-num text-[11px] text-[#e6c391] shrink-0">
                            {formatKwacha(val)}
                            {mortgaged ? ' · M' : ''}
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>

                {/* Live Offer Breakdown Box */}
                <div className="rounded-lg bg-[#140d09] border border-[#f5efe6]/10 px-2.5 py-2 space-y-1 text-[11px]">
                  <div className="flex justify-between text-[#a69584]">
                    <span>Deeds ({offerProps.length})</span>
                    <span className="font-mono-num text-[#e8d9c8]">{formatKwacha(myPropsValue)}</span>
                  </div>
                  <div className="flex justify-between text-[#a69584]">
                    <span>Cash</span>
                    <span className="font-mono-num text-[#e8d9c8]">{formatKwacha(clampedOfferCash)}</span>
                  </div>
                  <div className="flex justify-between pt-1 border-t border-[#f5efe6]/10 font-semibold text-xs">
                    <span className="text-[#f5efe6]">Offer total</span>
                    <span className="font-mono-num text-[#f2cfa0]">{formatKwacha(myTotalOffer)}</span>
                  </div>
                </div>
              </div>

              {/* PARTNER GIVES BOX */}
              <div className="border border-[#f5efe6]/10 rounded-xl p-3 bg-[#1b130e] flex flex-col gap-2.5">
                <p className="text-xs font-medium text-[#e8d9c8] flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 truncate">
                    <span
                      className="w-2 h-2 rounded-full border border-white/25 shrink-0"
                      style={{ backgroundColor: partner.token.color }}
                    />
                    <span className="truncate">{partner.name} gives</span>
                  </span>
                  <span className="font-mono-num text-[#e6c391] shrink-0">
                    {formatKwacha(partner.cash)}
                  </span>
                </p>

                {/* Kwacha Cash Input + Quick Chips */}
                <div className="space-y-1.5">
                  <label className="text-[11px] text-[#9c8c7c]">Cash (K)</label>
                  <input
                    type="number"
                    min={0}
                    max={partner.cash}
                    step={100}
                    value={requestCash}
                    onChange={(e) => {
                      setRequestCash(Math.max(0, Math.min(partner.cash, Number(e.target.value))));
                      setFeedback(null);
                    }}
                    className="w-full px-2.5 py-1.5 font-mono-num text-sm font-semibold bg-[#241912] text-[#f5efe6] border border-[#f5efe6]/12 rounded-lg focus:outline-none focus:border-[#c87d44]"
                  />
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      onClick={() => setRequestCash((v) => Math.min(partner.cash, v + 500))}
                      className="px-2 py-0.5 rounded bg-[#281d15] hover:bg-[#36261b] border border-[#f5efe6]/10 font-mono-num text-[10px] text-[#e8d9c8] cursor-pointer"
                    >
                      +K500
                    </button>
                    <button
                      type="button"
                      onClick={() => setRequestCash((v) => Math.min(partner.cash, v + 1000))}
                      className="px-2 py-0.5 rounded bg-[#281d15] hover:bg-[#36261b] border border-[#f5efe6]/10 font-mono-num text-[10px] text-[#e8d9c8] cursor-pointer"
                    >
                      +K1,000
                    </button>
                    <button
                      type="button"
                      onClick={handleMatchPartnerCash}
                      className="px-2 py-0.5 rounded bg-[#2d2116] hover:bg-[#3d2d1d] border border-[#c87d44]/40 text-[10px] text-[#e8be8c] cursor-pointer"
                    >
                      Match value
                    </button>
                    {requestCash > 0 && (
                      <button
                        type="button"
                        onClick={() => setRequestCash(0)}
                        className="px-2 py-0.5 rounded bg-transparent hover:bg-[#f5efe6]/8 text-[10px] text-[#9c8c7c] cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>

                {/* Partner Properties with Amounts */}
                <div className="space-y-1 max-h-40 overflow-y-auto thin-scroll flex-1">
                  {partnerTradable.length === 0 ? (
                    <p className="text-xs text-[#827162] py-1">No tradable deeds</p>
                  ) : (
                    partnerTradable.map((sp) => {
                      const val = getPropertyTradeValue(sp.id);
                      const mortgaged = state.properties[sp.id]?.mortgaged;
                      const checked = requestProps.includes(sp.id);
                      return (
                        <label
                          key={sp.id}
                          className={`flex items-center justify-between gap-2 text-xs rounded-lg px-2.5 py-1.5 cursor-pointer border transition-colors ${
                            checked
                              ? 'bg-[#2f2218] border-[#c87d44]/65 text-[#faf4ea]'
                              : 'bg-[#241912] border-[#f5efe6]/8 text-[#e2d4c5] hover:border-[#c87d44]/35'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleId(requestProps, setRequestProps, sp.id)}
                              className="accent-[#c87d44] shrink-0"
                            />
                            {sp.colorGroup && (
                              <span
                                className="w-2.5 h-2.5 rounded-[2px] shrink-0"
                                style={{ backgroundColor: COLOR_GROUP_META[sp.colorGroup].hex }}
                              />
                            )}
                            <span className="truncate">{sp.shortName}</span>
                          </span>
                          <span className="font-mono-num text-[11px] text-[#e6c391] shrink-0">
                            {formatKwacha(val)}
                            {mortgaged ? ' · M' : ''}
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>

                {/* Live Partner Offer Breakdown Box */}
                <div className="rounded-lg bg-[#140d09] border border-[#f5efe6]/10 px-2.5 py-2 space-y-1 text-[11px]">
                  <div className="flex justify-between text-[#a69584]">
                    <span>Deeds ({requestProps.length})</span>
                    <span className="font-mono-num text-[#e8d9c8]">{formatKwacha(partnerPropsValue)}</span>
                  </div>
                  <div className="flex justify-between text-[#a69584]">
                    <span>Cash</span>
                    <span className="font-mono-num text-[#e8d9c8]">{formatKwacha(clampedRequestCash)}</span>
                  </div>
                  <div className="flex justify-between pt-1 border-t border-[#f5efe6]/10 font-semibold text-xs">
                    <span className="text-[#f5efe6]">Offer total</span>
                    <span className="font-mono-num text-[#f2cfa0]">{formatKwacha(partnerTotalOffer)}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Live Trade Fairness Indicator */}
            {(myTotalOffer > 0 || partnerTotalOffer > 0) && (
              <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#1b130e] border border-[#f5efe6]/8 text-xs">
                <span className="text-[#a69584]">Offer balance</span>
                <span
                  className={`font-mono-num font-semibold ${
                    valueDiff === 0
                      ? 'text-[#6ed198]'
                      : valueDiff > 0
                        ? 'text-[#e8be8c]'
                        : 'text-[#f09e97]'
                  }`}
                >
                  {valueDiff === 0
                    ? 'Even trade'
                    : valueDiff > 0
                      ? `${fromPlayer.name} offering +${formatKwacha(valueDiff)} more`
                      : `${partner.name} giving +${formatKwacha(Math.abs(valueDiff))} more`}
                </span>
              </div>
            )}

            {feedback && (
              <p className="text-xs text-[#f09e97] bg-[#451c18] border border-[#b8463e]/40 rounded-lg px-3 py-2">
                {feedback}
              </p>
            )}

            <button
              onClick={handlePropose}
              className="w-full py-2.5 bg-[#c47438] hover:bg-[#d48244] text-[#170f0a] font-semibold text-sm rounded-xl cursor-pointer transition-colors"
            >
              Send offer to {partner.name}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
