import React, { useState } from 'react';
import { ArrowLeftRight, ChevronDown, ChevronUp, KeyRound, X } from 'lucide-react';
import { COLOR_GROUP_META, ZAMBIA_BOARD, formatKwacha } from '../data/zambiaBoard';
import { formatTradeSideSummary } from '../engine/gameEngine';
import { GameState, TradeOffer } from '../types/game';
import { soundManager } from '../utils/sound';

interface TradeWatchBannerProps {
  state: GameState;
  offer: TradeOffer;
  isProposer: boolean;
  onCancelTrade?: () => void;
}

export const TradeWatchBanner: React.FC<TradeWatchBannerProps> = ({
  state,
  offer,
  isProposer,
  onCancelTrade,
}) => {
  const fromPlayer = state.players.find((p) => p.id === offer.fromPlayerId);
  const toPlayer = state.players.find((p) => p.id === offer.toPlayerId);
  const isBotToBotDeal = Boolean(fromPlayer?.isBot && toPlayer?.isBot);
  const [expanded, setExpanded] = useState(isBotToBotDeal);

  if (!fromPlayer || !toPlayer) return null;

  const fromSummary = formatTradeSideSummary(
    offer.offerPropertyIds,
    offer.offerCash,
    offer.offerJailCards,
  );
  const toSummary = formatTradeSideSummary(
    offer.requestPropertyIds,
    offer.requestCash,
    offer.requestJailCards,
  );

  const renderAssetList = (propIds: number[], cash: number, jailCards: number) => {
    const empty = propIds.length === 0 && cash === 0 && jailCards === 0;
    if (empty) {
      return <p className="text-[11px] text-[#7c6d5f] italic">Nothing</p>;
    }
    return (
      <div className="space-y-1">
        {propIds.map((id) => {
          const sp = ZAMBIA_BOARD[id];
          if (!sp) return null;
          const prop = state.properties[id];
          const dotColor = sp.colorGroup
            ? COLOR_GROUP_META[sp.colorGroup].hex
            : sp.type === 'airport'
              ? '#9c8f80'
              : '#527c8c';
          return (
            <div key={id} className="flex items-center justify-between gap-1.5 text-[11px]">
              <span className="flex items-center gap-1.5 min-w-0 text-[#f5efe6]">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: dotColor }}
                />
                <span className="truncate">{sp.shortName}</span>
                {prop?.mortgaged && (
                  <span className="text-[9px] text-[#c77d76] shrink-0">(M)</span>
                )}
              </span>
              <span className="font-mono-num text-[10px] text-[#a69584] shrink-0">
                {formatKwacha(prop?.mortgaged ? (sp.mortgageValue ?? 0) : (sp.price ?? 0))}
              </span>
            </div>
          );
        })}
        {jailCards > 0 && (
          <div className="flex items-center gap-1.5 text-[11px] text-[#e8d9c8]">
            <KeyRound className="w-3 h-3 text-[#d99b52] shrink-0" strokeWidth={1.8} />
            <span>Jail pass{jailCards > 1 ? ` ×${jailCards}` : ''}</span>
          </div>
        )}
        {cash > 0 && (
          <p className="font-mono-num text-[11px] font-medium text-[#6ed198]">
            {formatKwacha(cash)}
          </p>
        )}
      </div>
    );
  };

  return (
    <div className="fixed top-3 left-1/2 -translate-x-1/2 z-40 w-[min(92vw,460px)] animate-sheet-rise pointer-events-auto">
      <div className="rounded-xl bg-[#1b130e]/96 border border-[#d98a4e]/60 shadow-[0_14px_34px_rgba(0,0,0,0.65)] overflow-hidden">
        {/* Compact Summary Bar */}
        <div className="px-3 py-2 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              soundManager.playUiTick();
              setExpanded((v) => !v);
            }}
            className="flex-1 min-w-0 text-left flex items-center gap-2 cursor-pointer group"
          >
            <ArrowLeftRight className="w-3.5 h-3.5 text-[#d98a4e] shrink-0" strokeWidth={1.8} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#faf4ea] leading-tight">
                {isBotToBotDeal && (
                  <span className="w-1.5 h-1.5 rounded-full bg-[#e6a45c] animate-pulse shrink-0" />
                )}
                <span className="truncate">
                  {isProposer
                    ? `Waiting for ${toPlayer.name}`
                    : isBotToBotDeal
                      ? `Live deal · ${fromPlayer.name} ↔ ${toPlayer.name}`
                      : `Live trade · ${fromPlayer.name} → ${toPlayer.name}`}
                </span>
              </div>
              <p className="text-[10.5px] text-[#c7b6a4] truncate mt-0.5 leading-tight">
                <span className="text-[#f5efe6]">{fromSummary}</span>
                <span className="mx-1 text-[#d98a4e]">↔</span>
                <span className="text-[#f5efe6]">{toSummary}</span>
              </p>
            </div>
            <span className="text-[#a69584] group-hover:text-[#faf4ea] transition-colors shrink-0">
              {expanded ? (
                <ChevronUp className="w-3.5 h-3.5" strokeWidth={1.8} />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" strokeWidth={1.8} />
              )}
            </span>
          </button>

          {isProposer && onCancelTrade && (
            <button
              type="button"
              onClick={() => {
                soundManager.playUiTick();
                onCancelTrade();
              }}
              className="px-2 py-1 rounded-lg bg-[#2a1b16] hover:bg-[#3a221b] border border-[#f5efe6]/10 text-[10.5px] font-medium text-[#e8b4ae] flex items-center gap-1 cursor-pointer transition-colors shrink-0"
              title="Withdraw trade offer"
            >
              <X className="w-3 h-3" strokeWidth={2} />
              <span>Cancel</span>
            </button>
          )}
        </div>

        {/* Expanded Two-Column Breakdown */}
        {expanded && (
          <div className="px-3 pb-2.5 pt-2 border-t border-[#f5efe6]/10 bg-[#140e0a]/90 grid grid-cols-2 gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 mb-1.5">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: fromPlayer.token.color }}
                />
                <span className="text-[10.5px] font-semibold text-[#e8d9c8] truncate">
                  {fromPlayer.name} offers
                </span>
              </div>
              {renderAssetList(offer.offerPropertyIds, offer.offerCash, offer.offerJailCards)}
            </div>

            <div className="min-w-0 border-l border-[#f5efe6]/8 pl-3">
              <div className="flex items-center gap-1.5 mb-1.5">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: toPlayer.token.color }}
                />
                <span className="text-[10.5px] font-semibold text-[#e8d9c8] truncate">
                  {toPlayer.name} gives
                </span>
              </div>
              {renderAssetList(
                offer.requestPropertyIds,
                offer.requestCash,
                offer.requestJailCards,
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
