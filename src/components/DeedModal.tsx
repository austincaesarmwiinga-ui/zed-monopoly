import React from 'react';
import { Building2, Home, Landmark, X } from 'lucide-react';
import {
  AIRPORT_RENTS,
  COLOR_GROUP_META,
  UTILITY_MULTIPLIER_ONE,
  UTILITY_MULTIPLIER_TWO,
  ZAMBIA_BOARD,
  formatKwacha,
} from '../data/zambiaBoard';
import {
  canBuildHouse,
  canMortgage,
  canSellHouse,
  canUnmortgage,
  getUnmortgageCost,
} from '../engine/gameEngine';
import { GameState } from '../types/game';
import { TokenPiece } from './TokenPiece';

interface DeedModalProps {
  state: GameState;
  spaceId: number;
  onClose: () => void;
  onBuildHouse: (spaceId: number) => void;
  onSellHouse: (spaceId: number) => void;
  onMortgage: (spaceId: number) => void;
  onUnmortgage: (spaceId: number) => void;
}

export const DeedModal: React.FC<DeedModalProps> = ({
  state,
  spaceId,
  onClose,
  onBuildHouse,
  onSellHouse,
  onMortgage,
  onUnmortgage,
}) => {
  const space = ZAMBIA_BOARD[spaceId];
  const prop = state.properties[spaceId];
  const owner = prop?.ownerId ? state.players.find((p) => p.id === prop.ownerId) : null;
  const currentPlayer = state.players[state.currentPlayerIndex];
  const isOwnerTurn = owner?.id === currentPlayer.id && !currentPlayer.isBot;
  const colorMeta = space.colorGroup ? COLOR_GROUP_META[space.colorGroup] : null;

  return (
    <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="bg-white border-2 border-neutral-900 rounded-xl shadow-[6px_6px_0px_#1a1a1a] w-full max-w-sm overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Classic Title Deed Header */}
        <div
          className="px-4 py-3.5 border-b-2 border-neutral-900 flex items-start justify-between gap-2"
          style={{
            backgroundColor: colorMeta ? colorMeta.hex : '#cde6d0',
            color: colorMeta ? colorMeta.textHex : '#111111',
          }}
        >
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest opacity-85">
              {space.province ? `${space.province} Province` : space.type.toUpperCase()}
            </p>
            <h3 className="text-lg font-black leading-tight">{space.name}</h3>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded hover:bg-black/15 cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 space-y-3 text-xs">
          {space.driver && (
            <p className="text-neutral-600 bg-neutral-50 border border-neutral-200 rounded p-2 leading-relaxed">
              {space.driver}
            </p>
          )}

          {/* Owner & Status */}
          {prop && (
            <div className="flex items-center justify-between bg-neutral-100 rounded px-3 py-2 border border-neutral-200">
              <span className="font-bold text-neutral-600">Owner</span>
              <span className="font-black text-neutral-900 flex items-center gap-1.5">
                {owner ? (
                  <>
                    <TokenPiece tokenId={owner.token.id} size="xs" />
                    <span style={{ color: owner.token.color }}>{owner.name}</span>
                    {prop.mortgaged && (
                      <span className="text-[10px] bg-red-600 text-white px-1.5 py-0.5 rounded">MORTGAGED</span>
                    )}
                  </>
                ) : (
                  <span className="text-emerald-700">Available ({formatKwacha(space.price ?? 0)})</span>
                )}
              </span>
            </div>
          )}

          {/* Rent Table for Properties */}
          {space.type === 'property' && space.rents && (
            <div className="border border-neutral-300 rounded-lg overflow-hidden">
              <div className="bg-neutral-100 px-3 py-1.5 font-black uppercase text-[10px] text-neutral-600 border-b border-neutral-300">
                Rent Schedule
              </div>
              <div className="divide-y divide-neutral-200 px-3">
                <div className="py-1.5 flex justify-between">
                  <span>Base Rent</span>
                  <span className="font-bold">{formatKwacha(space.rents[0])}</span>
                </div>
                <div className="py-1.5 flex justify-between">
                  <span>With Full Color Set</span>
                  <span className="font-bold">{formatKwacha(space.rents[0] * 2)}</span>
                </div>
                <div className="py-1.5 flex justify-between">
                  <span>With 1 House</span>
                  <span className="font-bold">{formatKwacha(space.rents[1])}</span>
                </div>
                <div className="py-1.5 flex justify-between">
                  <span>With 2 Houses</span>
                  <span className="font-bold">{formatKwacha(space.rents[2])}</span>
                </div>
                <div className="py-1.5 flex justify-between">
                  <span>With 3 Houses</span>
                  <span className="font-bold">{formatKwacha(space.rents[3])}</span>
                </div>
                <div className="py-1.5 flex justify-between">
                  <span>With 4 Houses</span>
                  <span className="font-bold">{formatKwacha(space.rents[4])}</span>
                </div>
                <div className="py-1.5 flex justify-between bg-amber-50/70 -mx-3 px-3">
                  <span className="font-bold">With HOTEL</span>
                  <span className="font-black text-red-700">{formatKwacha(space.rents[5])}</span>
                </div>
              </div>
              <div className="bg-neutral-50 border-t border-neutral-300 px-3 py-2 flex justify-between text-[11px]">
                <span>House Cost: <strong>{formatKwacha(space.houseCost ?? 0)}</strong></span>
                <span>Mortgage: <strong>{formatKwacha(space.mortgageValue ?? 0)}</strong></span>
              </div>
            </div>
          )}

          {/* Rent Table for Airports */}
          {space.type === 'airport' && (
            <div className="border border-neutral-300 rounded-lg overflow-hidden">
              <div className="bg-neutral-100 px-3 py-1.5 font-black uppercase text-[10px] text-neutral-600 border-b border-neutral-300">
                Airport Landing Fees
              </div>
              <div className="divide-y divide-neutral-200 px-3">
                {AIRPORT_RENTS.map((r, i) => (
                  <div key={i} className="py-1.5 flex justify-between">
                    <span>If {i + 1} Airport{i > 0 ? 's' : ''} owned</span>
                    <span className="font-bold">{formatKwacha(r)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Rent Table for Utilities */}
          {space.type === 'utility' && (
            <div className="border border-neutral-300 rounded-lg p-3 space-y-1.5">
              <p>• If 1 utility is owned, rent is <strong>{UTILITY_MULTIPLIER_ONE}x</strong> dice roll.</p>
              <p>• If both <strong>ZESCO &amp; Kafubu Water</strong> are owned, rent is <strong>{UTILITY_MULTIPLIER_TWO}x</strong> dice roll.</p>
              <p className="text-neutral-500 pt-1">Mortgage Value: {formatKwacha(space.mortgageValue ?? 0)}</p>
            </div>
          )}

          {/* Owner Actions */}
          {isOwnerTurn && prop && (
            <div className="pt-2 border-t border-neutral-200 grid grid-cols-2 gap-2">
              {canBuildHouse(state, currentPlayer.id, spaceId) && (
                <button
                  onClick={() => onBuildHouse(spaceId)}
                  className="flex items-center justify-center gap-1 py-2 px-2.5 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-lg border border-neutral-900 cursor-pointer"
                >
                  {prop.houses === 4 ? <Building2 className="w-3.5 h-3.5" /> : <Home className="w-3.5 h-3.5" />}
                  {prop.houses === 4 ? 'Build Hotel' : 'Build House'}
                </button>
              )}
              {canSellHouse(state, currentPlayer.id, spaceId) && (
                <button
                  onClick={() => onSellHouse(spaceId)}
                  className="py-2 px-2.5 bg-amber-100 hover:bg-amber-200 text-amber-950 font-bold rounded-lg border border-neutral-900 cursor-pointer"
                >
                  Sell Building (+{formatKwacha(Math.floor((space.houseCost ?? 0) / 2))})
                </button>
              )}
              {canMortgage(state, currentPlayer.id, spaceId) && (
                <button
                  onClick={() => onMortgage(spaceId)}
                  className="flex items-center justify-center gap-1 py-2 px-2.5 bg-neutral-100 hover:bg-neutral-200 text-neutral-900 font-bold rounded-lg border border-neutral-900 cursor-pointer"
                >
                  <Landmark className="w-3.5 h-3.5" />
                  Mortgage (+{formatKwacha(space.mortgageValue ?? 0)})
                </button>
              )}
              {canUnmortgage(state, currentPlayer.id, spaceId) && (
                <button
                  onClick={() => onUnmortgage(spaceId)}
                  className="py-2 px-2.5 bg-blue-700 hover:bg-blue-800 text-white font-bold rounded-lg border border-neutral-900 cursor-pointer"
                >
                  Unmortgage (-{formatKwacha(getUnmortgageCost(space))})
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
