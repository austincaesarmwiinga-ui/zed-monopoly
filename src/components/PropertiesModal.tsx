import React from 'react';
import { Building2, Home, X } from 'lucide-react';
import { COLOR_GROUP_META, ZAMBIA_BOARD, formatKwacha } from '../data/zambiaBoard';
import {
  canBuildHouse,
  canMortgage,
  canSellHouse,
  canUnmortgage,
  getUnmortgageCost,
} from '../engine/gameEngine';
import { GameState } from '../types/game';
import { TokenPiece } from './TokenPiece';

interface PropertiesModalProps {
  state: GameState;
  onClose: () => void;
  onBuildHouse: (spaceId: number) => void;
  onSellHouse: (spaceId: number) => void;
  onMortgage: (spaceId: number) => void;
  onUnmortgage: (spaceId: number) => void;
}

export const PropertiesModal: React.FC<PropertiesModalProps> = ({
  state,
  onClose,
  onBuildHouse,
  onSellHouse,
  onMortgage,
  onUnmortgage,
}) => {
  const player = state.players[state.currentPlayerIndex];
  const ownedSpaces = ZAMBIA_BOARD.filter((s) => state.properties[s.id]?.ownerId === player.id);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-[#241912] border border-[#c87d44]/35 rounded-2xl shadow-2xl w-full max-w-lg max-h-[86vh] flex flex-col overflow-hidden animate-sheet-rise"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-[#1b120d] border-b border-[#f5efe6]/10 px-5 py-3.5 flex items-center justify-between">
          <div>
            <h3 className="font-display font-semibold text-base text-[#f5efe6] flex items-center gap-2">
              <TokenPiece tokenId={player.token.id} size="xs" />
              <span>
                {player.name}&apos;s portfolio{' '}
                <span className="font-mono-num text-xs text-[#a69584]">({ownedSpaces.length})</span>
              </span>
            </h3>
            <p className="text-xs text-[#a69584] mt-0.5">
              Cash on hand:{' '}
              <span className="font-mono-num font-semibold text-[#e6c391]">
                {formatKwacha(player.cash)}
              </span>
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-[#a69584] hover:text-[#f5efe6] hover:bg-[#f5efe6]/10 rounded-lg cursor-pointer transition-colors"
            aria-label="Close"
          >
            <X className="w-4.5 h-4.5" strokeWidth={1.6} />
          </button>
        </div>

        <div className="p-4 overflow-y-auto thin-scroll space-y-2">
          {ownedSpaces.length === 0 ? (
            <p className="text-sm text-[#9c8c7c] text-center py-10">
              No deeds owned yet. Roll to acquire towns, airports, or utilities across Zambia.
            </p>
          ) : (
            ownedSpaces.map((sp) => {
              const prop = state.properties[sp.id];
              const colorMeta = sp.colorGroup ? COLOR_GROUP_META[sp.colorGroup] : null;
              const buildable = canBuildHouse(state, player.id, sp.id);
              const sellable = canSellHouse(state, player.id, sp.id);
              const mortgageable = canMortgage(state, player.id, sp.id);
              const unmortgageable = canUnmortgage(state, player.id, sp.id);

              return (
                <div
                  key={sp.id}
                  className="border border-[#f5efe6]/10 rounded-xl p-3 bg-[#1b130e] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-2.5 h-9 rounded-xs shrink-0 border border-black/30"
                      style={{ backgroundColor: colorMeta ? colorMeta.hex : '#8c7d6e' }}
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#f5efe6] truncate flex items-center gap-2">
                        {sp.shortName}
                        {prop.mortgaged && (
                          <span className="text-[10px] bg-[#7c231e] text-[#faf4ea] px-1.5 py-0.5 rounded">
                            Mortgaged
                          </span>
                        )}
                      </p>
                      <p className="text-[11px] text-[#9c8c7c] mt-0.5">
                        {sp.province ? `${sp.province} · ` : ''}
                        {prop.houses === 5
                          ? '1 Hotel'
                          : prop.houses > 0
                            ? `${prop.houses} House${prop.houses > 1 ? 's' : ''}`
                            : 'Unimproved'}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {buildable && (
                      <button
                        onClick={() => onBuildHouse(sp.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#1f6e46] hover:bg-[#268253] text-[#faf4ea] text-xs font-medium rounded-lg cursor-pointer transition-colors"
                      >
                        {prop.houses === 4 ? (
                          <Building2 className="w-3.5 h-3.5" strokeWidth={1.6} />
                        ) : (
                          <Home className="w-3.5 h-3.5" strokeWidth={1.6} />
                        )}
                        +{prop.houses === 4 ? 'Hotel' : 'House'}{' '}
                        <span className="font-mono-num">({formatKwacha(sp.houseCost ?? 0)})</span>
                      </button>
                    )}
                    {sellable && (
                      <button
                        onClick={() => onSellHouse(sp.id)}
                        className="px-2.5 py-1.5 bg-[#332418] hover:bg-[#422f1f] text-[#e8be8c] text-xs font-medium rounded-lg border border-[#c87d44]/30 cursor-pointer transition-colors"
                      >
                        Sell <span className="font-mono-num">(+{formatKwacha(Math.floor((sp.houseCost ?? 0) / 2))})</span>
                      </button>
                    )}
                    {mortgageable && (
                      <button
                        onClick={() => onMortgage(sp.id)}
                        className="px-2.5 py-1.5 bg-[#2a1f18] hover:bg-[#382920] text-[#e8d9c8] text-xs font-medium rounded-lg border border-[#f5efe6]/12 cursor-pointer transition-colors"
                      >
                        Mortgage <span className="font-mono-num">(+{formatKwacha(sp.mortgageValue ?? 0)})</span>
                      </button>
                    )}
                    {unmortgageable && (
                      <button
                        onClick={() => onUnmortgage(sp.id)}
                        className="px-2.5 py-1.5 bg-[#244e7a] hover:bg-[#2d5f94] text-[#faf4ea] text-xs font-medium rounded-lg cursor-pointer transition-colors"
                      >
                        Redeem <span className="font-mono-num">(-{formatKwacha(getUnmortgageCost(sp))})</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
