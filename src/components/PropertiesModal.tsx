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
    <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="bg-white border-2 border-neutral-900 rounded-xl shadow-[6px_6px_0px_#1a1a1a] w-full max-w-lg max-h-[88vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-[#cde6d0] border-b-2 border-neutral-900 px-4 py-3 flex items-center justify-between">
          <div>
            <h3 className="font-black uppercase text-sm tracking-wide flex items-center gap-1.5">
              <TokenPiece tokenId={player.token.id} size="xs" />
              <span>{player.name}&apos;s Properties ({ownedSpaces.length})</span>
            </h3>
            <p className="text-xs font-semibold text-neutral-700">
              Available Cash: {formatKwacha(player.cash)}
            </p>
          </div>
          <button onClick={onClose} className="p-1 hover:bg-black/10 rounded cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto thin-scroll space-y-2.5">
          {ownedSpaces.length === 0 ? (
            <p className="text-sm text-neutral-500 text-center py-8">
              You don&apos;t own any properties yet. Roll the dice and start building your Zambian empire!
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
                  className="border border-neutral-300 rounded-lg p-3 bg-neutral-50 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-3.5 h-10 rounded-xs border border-neutral-900 shrink-0"
                      style={{ backgroundColor: colorMeta ? colorMeta.hex : '#94a3b8' }}
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-black text-neutral-900 truncate flex items-center gap-1.5">
                        {sp.shortName}
                        {prop.mortgaged && (
                          <span className="text-[10px] bg-red-600 text-white px-1.5 py-0.5 rounded">MORT</span>
                        )}
                      </p>
                      <p className="text-[11px] text-neutral-600">
                        {sp.province ? `${sp.province} • ` : ''}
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
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded border border-neutral-900 cursor-pointer"
                      >
                        {prop.houses === 4 ? <Building2 className="w-3.5 h-3.5" /> : <Home className="w-3.5 h-3.5" />}
                        +{prop.houses === 4 ? 'Hotel' : 'House'} ({formatKwacha(sp.houseCost ?? 0)})
                      </button>
                    )}
                    {sellable && (
                      <button
                        onClick={() => onSellHouse(sp.id)}
                        className="px-2.5 py-1.5 bg-amber-100 hover:bg-amber-200 text-amber-950 text-xs font-bold rounded border border-neutral-900 cursor-pointer"
                      >
                        Sell (+{formatKwacha(Math.floor((sp.houseCost ?? 0) / 2))})
                      </button>
                    )}
                    {mortgageable && (
                      <button
                        onClick={() => onMortgage(sp.id)}
                        className="px-2.5 py-1.5 bg-white hover:bg-neutral-100 text-neutral-900 text-xs font-bold rounded border border-neutral-900 cursor-pointer"
                      >
                        Mortgage (+{formatKwacha(sp.mortgageValue ?? 0)})
                      </button>
                    )}
                    {unmortgageable && (
                      <button
                        onClick={() => onUnmortgage(sp.id)}
                        className="px-2.5 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold rounded border border-neutral-900 cursor-pointer"
                      >
                        Unmortgage (-{formatKwacha(getUnmortgageCost(sp))})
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
