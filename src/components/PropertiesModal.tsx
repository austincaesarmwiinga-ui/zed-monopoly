import React from 'react';
import { Building2, Home, KeyRound, Landmark, X } from 'lucide-react';
import { COLOR_GROUP_META, ZAMBIA_BOARD, formatKwacha } from '../data/zambiaBoard';
import {
  canBuildHouse,
  canMortgage,
  canSellHouse,
  canUnmortgage,
  getUnmortgageCost,
  hasFullColorSet,
} from '../engine/gameEngine';
import { GameState } from '../types/game';
import { soundManager } from '../utils/sound';
import { TokenPiece } from './TokenPiece';

interface PropertiesModalProps {
  state: GameState;
  onClose: () => void;
  onBuildHouse: (spaceId: number) => void;
  onSellHouse: (spaceId: number) => void;
  onMortgage: (spaceId: number) => void;
  onUnmortgage: (spaceId: number) => void;
  onUseJailCard?: () => void;
}

export const PropertiesModal: React.FC<PropertiesModalProps> = ({
  state,
  onClose,
  onBuildHouse,
  onSellHouse,
  onMortgage,
  onUnmortgage,
  onUseJailCard,
}) => {
  const player = state.players[state.currentPlayerIndex];
  const ownedSpaces = ZAMBIA_BOARD.filter((s) => state.properties[s.id]?.ownerId === player.id);
  const canUseJailPassNow =
    Boolean(onUseJailCard) &&
    !player.isBot &&
    player.inJail &&
    state.phase === 'ROLL' &&
    player.getOutOfJailCards > 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-[#211711] border border-[#c87d44]/40 rounded-2xl shadow-[0_28px_64px_rgba(0,0,0,0.72)] w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden animate-sheet-rise"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mukwa Vault Header */}
        <div className="bg-[#18100b] border-b border-[#f5efe6]/10 px-5 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-9 h-9 rounded-lg bg-[#241912] border flex items-center justify-center shrink-0"
              style={{ borderColor: player.token.color }}
            >
              <TokenPiece tokenId={player.token.id} size="sm" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display font-semibold text-base text-[#faf4ea] truncate">
                {player.name}&apos;s deeds &amp; passes
              </h3>
              <div className="flex items-center gap-3 text-[11px] text-[#a69584] mt-0.5">
                <span>
                  Deeds <strong className="font-mono-num text-[#f5efe6]">{ownedSpaces.length}</strong>
                </span>
                <span>
                  Passes{' '}
                  <strong className="font-mono-num text-[#e6be8a]">{player.getOutOfJailCards}</strong>
                </span>
                <span>
                  Cash{' '}
                  <strong className="font-mono-num text-[#6ed198]">
                    {formatKwacha(player.cash)}
                  </strong>
                </span>
              </div>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 text-[#a69584] hover:text-[#f5efe6] hover:bg-[#f5efe6]/10 rounded-lg cursor-pointer transition-colors"
            aria-label="Close"
          >
            <X className="w-4.5 h-4.5" strokeWidth={1.6} />
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto thin-scroll space-y-5">
          {/* ================= SPECIAL PASSES SHELF (GET OUT OF JAIL FREE) ================= */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-[#d9c7b4] flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-[#d99b52]" strokeWidth={1.7} />
                Special passes
              </span>
              <span className="font-mono-num text-[11px] text-[#9c8c7c]">
                {player.getOutOfJailCards} held
              </span>
            </div>

            {player.getOutOfJailCards > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {Array.from({ length: player.getOutOfJailCards }).map((_, idx) => (
                  <div
                    key={idx}
                    className="linen-tile rounded-xl border border-[#3a2b20] p-2 shadow-md text-[#1f1610]"
                  >
                    <div className="rounded-lg border border-[#b56128]/55 px-3 py-2.5 flex items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-lg bg-[#241912] border border-[#c87d44]/60 flex items-center justify-center shrink-0 text-[#f2cfa0]">
                          <KeyRound className="w-4.5 h-4.5" strokeWidth={1.7} />
                        </div>
                        <div className="min-w-0">
                          <p className="font-display text-sm font-bold leading-tight text-[#1f1610]">
                            Get Out of Jail Free
                          </p>
                          <p className="text-[11px] text-[#5e4733] mt-0.5">
                            Use in Jail or trade · <span className="font-mono-num font-semibold">K500</span> value
                          </p>
                        </div>
                      </div>

                      {canUseJailPassNow ? (
                        <button
                          onClick={() => {
                            soundManager.playUiTick();
                            onUseJailCard?.();
                            onClose();
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#244e7a] hover:bg-[#2d5f94] text-[#faf4ea] text-xs font-semibold shrink-0 cursor-pointer transition-colors"
                        >
                          Use now
                        </button>
                      ) : (
                        <span className="px-2 py-0.5 rounded bg-[#e5d9c3] border border-[#8c6b48]/30 text-[10px] font-medium text-[#5e4733] shrink-0">
                          Saved
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-xl bg-[#18100b]/80 border border-[#f5efe6]/8 px-3.5 py-2.5 text-xs text-[#8f7f70]">
                No special passes saved yet. Drawn Get Out of Jail Free cards are stored here and can be used or traded.
              </div>
            )}
          </div>

          {/* ================= MINI LINEN TITLE DEED CARDS GRID ================= */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-[#d9c7b4] flex items-center gap-1.5">
                <Landmark className="w-3.5 h-3.5 text-[#d98a4e]" strokeWidth={1.7} />
                Title deeds
              </span>
              <span className="font-mono-num text-[11px] text-[#9c8c7c]">
                {ownedSpaces.length} owned
              </span>
            </div>

            {ownedSpaces.length === 0 ? (
              <div className="rounded-xl bg-[#18100b]/80 border border-[#f5efe6]/8 px-4 py-8 text-center text-xs text-[#9c8c7c]">
                No title deeds owned yet. Roll the dice to acquire towns, airports, or utilities across Zambia.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {ownedSpaces.map((sp) => {
                  const prop = state.properties[sp.id];
                  const colorMeta = sp.colorGroup ? COLOR_GROUP_META[sp.colorGroup] : null;
                  const isMonopoly = sp.colorGroup
                    ? hasFullColorSet(state, player.id, sp.colorGroup)
                    : false;
                  const buildable = canBuildHouse(state, player.id, sp.id);
                  const sellable = canSellHouse(state, player.id, sp.id);
                  const mortgageable = canMortgage(state, player.id, sp.id);
                  const unmortgageable = canUnmortgage(state, player.id, sp.id);

                  return (
                    <div
                      key={sp.id}
                      className={`linen-tile rounded-xl border border-[#3a2b20] p-2 shadow-md text-[#1f1610] flex flex-col justify-between gap-2 ${
                        prop.mortgaged ? 'opacity-80' : ''
                      }`}
                    >
                      <div>
                        {/* Colored Province Deed Header */}
                        <div
                          className="rounded-lg px-3 py-2 border border-black/15 flex items-center justify-between gap-2"
                          style={{
                            backgroundColor: colorMeta ? colorMeta.hex : '#ded4c2',
                            color: colorMeta ? colorMeta.textHex : '#1f1610',
                          }}
                        >
                          <div className="min-w-0">
                            <p className="text-[9.5px] font-medium tracking-[0.12em] opacity-85 truncate">
                              {sp.province ?? (sp.type === 'airport' ? 'Airport' : 'Utility')}
                            </p>
                            <p className="font-display text-sm font-bold leading-snug truncate">
                              {sp.shortName}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <span className="font-mono-num text-xs font-semibold block">
                              {formatKwacha(sp.price ?? 0)}
                            </span>
                            {isMonopoly && !prop.mortgaged && (
                              <span className="text-[9px] font-semibold opacity-90">Full set</span>
                            )}
                          </div>
                        </div>

                        {/* Status Row */}
                        <div className="flex items-center justify-between px-1.5 pt-2 text-[11px] text-[#4a392a]">
                          <span className="font-medium">
                            {prop.mortgaged ? (
                              <span className="px-1.5 py-0.5 rounded bg-[#942622] text-[#faf4ea] text-[10px] font-semibold">
                                Mortgaged
                              </span>
                            ) : prop.houses === 5 ? (
                              <span className="text-[#942622] font-semibold">1 Hotel built</span>
                            ) : prop.houses > 0 ? (
                              <span className="text-[#1f6e46] font-semibold">
                                {prop.houses} House{prop.houses > 1 ? 's' : ''}
                              </span>
                            ) : (
                              <span>Unimproved deed</span>
                            )}
                          </span>
                          <span className="font-mono-num text-[#6e5742]">
                            Mort {formatKwacha(sp.mortgageValue ?? 0)}
                          </span>
                        </div>
                      </div>

                      {/* Tactile Deed Controls */}
                      <div className="flex flex-wrap gap-1.5 pt-1.5 border-t border-[#8c6b48]/25">
                        {buildable && (
                          <button
                            onClick={() => onBuildHouse(sp.id)}
                            className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 bg-[#1f6e46] hover:bg-[#268253] text-[#faf4ea] text-[11px] font-semibold rounded-lg cursor-pointer transition-colors"
                          >
                            {prop.houses === 4 ? (
                              <Building2 className="w-3 h-3" strokeWidth={1.7} />
                            ) : (
                              <Home className="w-3 h-3" strokeWidth={1.7} />
                            )}
                            <span>
                              +{prop.houses === 4 ? 'Hotel' : 'House'}{' '}
                              <span className="font-mono-num">({formatKwacha(sp.houseCost ?? 0)})</span>
                            </span>
                          </button>
                        )}
                        {sellable && (
                          <button
                            onClick={() => onSellHouse(sp.id)}
                            className="px-2.5 py-1.5 bg-[#e6d7be] hover:bg-[#d9c5a5] text-[#2b1f16] text-[11px] font-medium rounded-lg border border-[#8c6b48]/40 cursor-pointer transition-colors"
                          >
                            <span>
                              Sell{' '}
                              <span className="font-mono-num">
                                (+{formatKwacha(Math.floor((sp.houseCost ?? 0) / 2))})
                              </span>
                            </span>
                          </button>
                        )}
                        {mortgageable && (
                          <button
                            onClick={() => onMortgage(sp.id)}
                            className="px-2.5 py-1.5 bg-[#e8dfcf] hover:bg-[#dcd0ba] text-[#2b1f16] text-[11px] font-medium rounded-lg border border-[#8c6b48]/40 cursor-pointer transition-colors"
                          >
                            <span>
                              Mortgage{' '}
                              <span className="font-mono-num">
                                (+{formatKwacha(sp.mortgageValue ?? 0)})
                              </span>
                            </span>
                          </button>
                        )}
                        {unmortgageable && (
                          <button
                            onClick={() => onUnmortgage(sp.id)}
                            className="flex-1 px-2.5 py-1.5 bg-[#244e7a] hover:bg-[#2d5f94] text-[#faf4ea] text-[11px] font-semibold rounded-lg cursor-pointer transition-colors"
                          >
                            <span>
                              Redeem{' '}
                              <span className="font-mono-num">(-{formatKwacha(getUnmortgageCost(sp))})</span>
                            </span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
