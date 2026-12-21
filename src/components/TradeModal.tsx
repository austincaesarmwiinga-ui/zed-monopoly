import React, { useMemo, useState } from 'react';
import { X, ArrowLeftRight } from 'lucide-react';
import { COLOR_GROUP_META, ZAMBIA_BOARD, formatKwacha, getGroupSpaceIds } from '../data/zambiaBoard';
import { GameState, TradeOffer } from '../types/game';
import { shouldBotAcceptTrade } from '../engine/botAI';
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

  const toggleId = (list: number[], setList: React.Dispatch<React.SetStateAction<number[]>>, id: number) => {
    setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const handlePropose = () => {
    if (!partner) return;
    if (
      offerCash === 0 &&
      requestCash === 0 &&
      offerProps.length === 0 &&
      requestProps.length === 0
    ) {
      setFeedback('Add cash or at least one property to propose a trade.');
      return;
    }

    const offer: TradeOffer = {
      id: `trade-${Date.now()}`,
      fromPlayerId: fromPlayer.id,
      toPlayerId: partner.id,
      offerCash: Math.min(offerCash, fromPlayer.cash),
      offerPropertyIds: offerProps,
      offerJailCards: 0,
      requestCash: Math.min(requestCash, partner.cash),
      requestPropertyIds: requestProps,
      requestJailCards: 0,
    };

    if (partner.isBot) {
      if (shouldBotAcceptTrade(state, offer)) {
        onExecuteTrade(offer);
        onClose();
      } else {
        setFeedback(`${partner.name} declined — try sweetening the Kwacha offer or balancing the properties.`);
      }
    } else {
      setAwaitingHumanConfirm(offer);
    }
  };

  if (!partner) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
      <div className="bg-white border-2 border-neutral-900 rounded-xl shadow-[6px_6px_0px_#1a1a1a] w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="bg-[#cde6d0] border-b-2 border-neutral-900 px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ArrowLeftRight className="w-5 h-5" />
            <h3 className="font-black uppercase text-sm tracking-wide">Propose a Trade</h3>
          </div>
          <button onClick={onClose} className="p-1 hover:bg-black/10 rounded cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        {awaitingHumanConfirm ? (
          <div className="p-5 space-y-4">
            <p className="text-sm font-bold text-neutral-900">
              Pass device to <span style={{ color: partner.token.color }}>{partner.name}</span> to confirm:
            </p>
            <div className="grid grid-cols-2 gap-3 text-xs bg-neutral-50 border border-neutral-300 rounded-lg p-3">
              <div>
                <p className="font-black uppercase text-neutral-500 mb-1">{fromPlayer.name} Gives</p>
                {awaitingHumanConfirm.offerCash > 0 && (
                  <p className="font-bold text-emerald-700">{formatKwacha(awaitingHumanConfirm.offerCash)}</p>
                )}
                {awaitingHumanConfirm.offerPropertyIds.map((id) => (
                  <p key={id} className="font-semibold">• {ZAMBIA_BOARD[id].shortName}</p>
                ))}
              </div>
              <div>
                <p className="font-black uppercase text-neutral-500 mb-1">{partner.name} Gives</p>
                {awaitingHumanConfirm.requestCash > 0 && (
                  <p className="font-bold text-emerald-700">{formatKwacha(awaitingHumanConfirm.requestCash)}</p>
                )}
                {awaitingHumanConfirm.requestPropertyIds.map((id) => (
                  <p key={id} className="font-semibold">• {ZAMBIA_BOARD[id].shortName}</p>
                ))}
              </div>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => {
                  onExecuteTrade(awaitingHumanConfirm);
                  onClose();
                }}
                className="flex-1 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-sm rounded-lg border border-neutral-900 cursor-pointer"
              >
                Accept Trade
              </button>
              <button
                onClick={() => setAwaitingHumanConfirm(null)}
                className="flex-1 py-2.5 bg-neutral-100 hover:bg-neutral-200 font-bold text-sm rounded-lg border border-neutral-900 cursor-pointer"
              >
                Decline
              </button>
            </div>
          </div>
        ) : (
          <div className="p-4 overflow-y-auto thin-scroll space-y-4">
            {/* Partner Selector */}
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-neutral-600 uppercase">Trade With:</span>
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
                    className={`px-2.5 py-1 rounded-md text-xs font-bold border cursor-pointer inline-flex items-center gap-1 ${
                      partnerId === p.id
                        ? 'bg-neutral-900 text-white border-neutral-900'
                        : 'bg-neutral-100 text-neutral-800 border-neutral-300'
                    }`}
                  >
                    <TokenPiece tokenId={p.token.id} size="xs" />
                    <span>{p.name}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Your Offer */}
              <div className="border border-neutral-300 rounded-lg p-3 bg-neutral-50 space-y-2.5">
                <p className="text-xs font-black uppercase text-neutral-800">
                  {fromPlayer.name} Offers (Cash: {formatKwacha(fromPlayer.cash)})
                </p>
                <div>
                  <label className="text-[11px] font-semibold text-neutral-600">Kwacha (K)</label>
                  <input
                    type="number"
                    min={0}
                    max={fromPlayer.cash}
                    step={100}
                    value={offerCash}
                    onChange={(e) => setOfferCash(Math.max(0, Number(e.target.value)))}
                    className="w-full mt-0.5 px-2.5 py-1.5 text-sm font-bold bg-white border border-neutral-300 rounded"
                  />
                </div>
                <div className="space-y-1 max-h-40 overflow-y-auto thin-scroll">
                  {myTradable.length === 0 ? (
                    <p className="text-xs text-neutral-500 italic">No tradable properties</p>
                  ) : (
                    myTradable.map((sp) => (
                      <label
                        key={sp.id}
                        className="flex items-center gap-2 text-xs bg-white border border-neutral-200 rounded px-2 py-1 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={offerProps.includes(sp.id)}
                          onChange={() => toggleId(offerProps, setOfferProps, sp.id)}
                        />
                        {sp.colorGroup && (
                          <span
                            className="w-2.5 h-2.5 rounded-xs shrink-0"
                            style={{ backgroundColor: COLOR_GROUP_META[sp.colorGroup].hex }}
                          />
                        )}
                        <span className="font-semibold truncate">{sp.shortName}</span>
                      </label>
                    ))
                  )}
                </div>
              </div>

              {/* Partner Gives */}
              <div className="border border-neutral-300 rounded-lg p-3 bg-neutral-50 space-y-2.5">
                <p className="text-xs font-black uppercase text-neutral-800">
                  {partner.name} Gives (Cash: {formatKwacha(partner.cash)})
                </p>
                <div>
                  <label className="text-[11px] font-semibold text-neutral-600">Kwacha (K)</label>
                  <input
                    type="number"
                    min={0}
                    max={partner.cash}
                    step={100}
                    value={requestCash}
                    onChange={(e) => setRequestCash(Math.max(0, Number(e.target.value)))}
                    className="w-full mt-0.5 px-2.5 py-1.5 text-sm font-bold bg-white border border-neutral-300 rounded"
                  />
                </div>
                <div className="space-y-1 max-h-40 overflow-y-auto thin-scroll">
                  {partnerTradable.length === 0 ? (
                    <p className="text-xs text-neutral-500 italic">No tradable properties</p>
                  ) : (
                    partnerTradable.map((sp) => (
                      <label
                        key={sp.id}
                        className="flex items-center gap-2 text-xs bg-white border border-neutral-200 rounded px-2 py-1 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={requestProps.includes(sp.id)}
                          onChange={() => toggleId(requestProps, setRequestProps, sp.id)}
                        />
                        {sp.colorGroup && (
                          <span
                            className="w-2.5 h-2.5 rounded-xs shrink-0"
                            style={{ backgroundColor: COLOR_GROUP_META[sp.colorGroup].hex }}
                          />
                        )}
                        <span className="font-semibold truncate">{sp.shortName}</span>
                      </label>
                    ))
                  )}
                </div>
              </div>
            </div>

            {feedback && (
              <p className="text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded p-2">
                {feedback}
              </p>
            )}

            <button
              onClick={handlePropose}
              className="w-full py-2.5 bg-[#1f6f43] hover:bg-[#175734] text-white font-black text-sm uppercase rounded-lg border-2 border-neutral-900 cursor-pointer"
            >
              Send Trade Offer to {partner.name}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
