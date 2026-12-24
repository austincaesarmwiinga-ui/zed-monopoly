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
  getColorGroupHouseTotal,
  getNextBuildableSpaceInGroup,
  getNextSellableSpaceInGroup,
  getUnmortgageCost,
  hasFullColorSet,
} from '../engine/gameEngine';
import { GameState } from '../types/game';
import { TokenPiece } from './TokenPiece';

interface DeedModalProps {
  state: GameState;
  spaceId: number;
  /** In online play, restrict build/mortgage controls strictly to the local player */
  localPlayerId?: string | null;
  onClose: () => void;
  onBuildHouse: (spaceId: number) => void;
  onSellHouse: (spaceId: number) => void;
  onMortgage: (spaceId: number) => void;
  onUnmortgage: (spaceId: number) => void;
}

export const DeedModal: React.FC<DeedModalProps> = ({
  state,
  spaceId,
  localPlayerId = null,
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
  const isOwnerTurn =
    owner?.id === currentPlayer.id &&
    !currentPlayer.isBot &&
    (localPlayerId === null || localPlayerId === currentPlayer.id);
  const colorMeta = space.colorGroup ? COLOR_GROUP_META[space.colorGroup] : null;
  const ownsFullSet =
    Boolean(isOwnerTurn && space.colorGroup && hasFullColorSet(state, currentPlayer.id, space.colorGroup));
  const setHouseTotal = space.colorGroup ? getColorGroupHouseTotal(state, space.colorGroup) : 0;
  const directBuildEligible = isOwnerTurn && canBuildHouse(state, currentPlayer.id, spaceId);
  const directSellEligible = isOwnerTurn && canSellHouse(state, currentPlayer.id, spaceId);
  const targetBuildId = directBuildEligible
    ? spaceId
    : ownsFullSet && space.colorGroup
      ? getNextBuildableSpaceInGroup(state, currentPlayer.id, space.colorGroup)
      : null;
  const targetSellId = directSellEligible
    ? spaceId
    : ownsFullSet && space.colorGroup
      ? getNextSellableSpaceInGroup(state, currentPlayer.id, space.colorGroup)
      : null;
  const targetBuildProp = targetBuildId !== null ? state.properties[targetBuildId] : null;
  const targetSellProp = targetSellId !== null ? state.properties[targetSellId] : null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="linen-tile border border-[#3a2b20] rounded-xl shadow-[0_24px_56px_rgba(0,0,0,0.65)] w-full max-w-sm overflow-hidden text-[#1f1610] animate-sheet-rise"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Title Deed Header */}
        <div
          className="px-4 py-3.5 border-b border-[#3a2b20]/40 flex items-start justify-between gap-2"
          style={{
            backgroundColor: colorMeta ? colorMeta.hex : '#ded4c2',
            color: colorMeta ? colorMeta.textHex : '#1f1610',
          }}
        >
          <div>
            <p className="text-[10px] font-medium tracking-[0.14em] opacity-85">
              {space.province ? `${space.province} Province` : space.type}
            </p>
            <h3 className="font-display text-lg font-bold leading-snug mt-0.5">{space.name}</h3>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-md hover:bg-black/15 cursor-pointer transition-colors"
            aria-label="Close"
          >
            <X className="w-4.5 h-4.5" strokeWidth={1.6} />
          </button>
        </div>

        <div className="p-4 space-y-3 text-xs">
          {space.driver && (
            <p className="text-[#4a392a] bg-[#e8dfcf]/80 border border-[#8c6b48]/25 rounded-lg p-2.5 leading-relaxed">
              {space.driver}
            </p>
          )}

          {/* Owner & Status */}
          {prop && (
            <div className="flex items-center justify-between bg-[#e8dfcf]/80 rounded-lg px-3 py-2 border border-[#8c6b48]/25">
              <span className="text-[#5e4733]">Owner</span>
              <span className="font-semibold text-[#1f1610] flex items-center gap-1.5">
                {owner ? (
                  <>
                    <TokenPiece tokenId={owner.token.id} size="xs" />
                    <span
                      className="w-2.5 h-2.5 rounded-full border border-black/25 shrink-0"
                      style={{ backgroundColor: owner.token.color }}
                    />
                    <span className="text-[#1f1610]">{owner.name}</span>
                    {prop.mortgaged && (
                      <span className="text-[10px] bg-[#942622] text-[#faf4ea] px-1.5 py-0.5 rounded">
                        Mortgaged
                      </span>
                    )}
                  </>
                ) : (
                  <span className="text-[#1f6e46] font-mono-num">
                    Available ({formatKwacha(space.price ?? 0)})
                  </span>
                )}
              </span>
            </div>
          )}

          {/* Rent Table for Properties */}
          {space.type === 'property' && space.rents && (
            <div className="border border-[#8c6b48]/35 rounded-lg overflow-hidden bg-[#f8f3e9]">
              <div className="bg-[#e8dfcf] px-3 py-1.5 font-medium text-[11px] text-[#5e4733] border-b border-[#8c6b48]/25">
                Rent schedule
              </div>
              <div className="divide-y divide-[#8c6b48]/20 px-3">
                <div className="py-1.5 flex justify-between">
                  <span>Base rent</span>
                  <span className="font-mono-num font-semibold">{formatKwacha(space.rents[0])}</span>
                </div>
                <div className="py-1.5 flex justify-between">
                  <span>With full colour set</span>
                  <span className="font-mono-num font-semibold">{formatKwacha(space.rents[0] * 2)}</span>
                </div>
                <div className="py-1.5 flex justify-between">
                  <span>1 House</span>
                  <span className="font-mono-num font-semibold">{formatKwacha(space.rents[1])}</span>
                </div>
                <div className="py-1.5 flex justify-between">
                  <span>2 Houses</span>
                  <span className="font-mono-num font-semibold">{formatKwacha(space.rents[2])}</span>
                </div>
                <div className="py-1.5 flex justify-between">
                  <span>3 Houses</span>
                  <span className="font-mono-num font-semibold">{formatKwacha(space.rents[3])}</span>
                </div>
                <div className="py-1.5 flex justify-between">
                  <span>4 Houses</span>
                  <span className="font-mono-num font-semibold">{formatKwacha(space.rents[4])}</span>
                </div>
                <div className="py-1.5 flex justify-between bg-[#e8dfcf]/65 -mx-3 px-3">
                  <span className="font-semibold">Hotel</span>
                  <span className="font-mono-num font-semibold text-[#942622]">
                    {formatKwacha(space.rents[5])}
                  </span>
                </div>
              </div>
              <div className="bg-[#ebe3d4] border-t border-[#8c6b48]/25 px-3 py-2 flex justify-between text-[11px] text-[#4a392a]">
                <span>
                  House cost <strong className="font-mono-num">{formatKwacha(space.houseCost ?? 0)}</strong>
                </span>
                <span>
                  Mortgage <strong className="font-mono-num">{formatKwacha(space.mortgageValue ?? 0)}</strong>
                </span>
              </div>
            </div>
          )}

          {/* Rent Table for Airports */}
          {space.type === 'airport' && (
            <div className="border border-[#8c6b48]/35 rounded-lg overflow-hidden bg-[#f8f3e9]">
              <div className="bg-[#e8dfcf] px-3 py-1.5 font-medium text-[11px] text-[#5e4733] border-b border-[#8c6b48]/25">
                Airport landing fees
              </div>
              <div className="divide-y divide-[#8c6b48]/20 px-3">
                {AIRPORT_RENTS.map((r, i) => (
                  <div key={i} className="py-1.5 flex justify-between">
                    <span>
                      {i + 1} Airport{i > 0 ? 's' : ''} owned
                    </span>
                    <span className="font-mono-num font-semibold">{formatKwacha(r)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Rent Table for Utilities */}
          {space.type === 'utility' && (
            <div className="border border-[#8c6b48]/35 rounded-lg p-3 space-y-1.5 bg-[#f8f3e9]">
              <p>
                1 utility owned: <strong className="font-mono-num">{UTILITY_MULTIPLIER_ONE}x</strong> dice roll.
              </p>
              <p>
                Both ZESCO &amp; Kafubu Water:{' '}
                <strong className="font-mono-num">{UTILITY_MULTIPLIER_TWO}x</strong> dice roll.
              </p>
              <p className="text-[#6e5742] pt-1">
                Mortgage value: <span className="font-mono-num">{formatKwacha(space.mortgageValue ?? 0)}</span>
              </p>
            </div>
          )}

          {/* Owner Actions */}
          {isOwnerTurn && prop && (
            <div className="pt-2 border-t border-[#8c6b48]/25 grid grid-cols-2 gap-2">
              {targetBuildId !== null && (
                <button
                  onClick={() => onBuildHouse(targetBuildId)}
                  className="flex items-center justify-center gap-1.5 py-2 px-2.5 bg-[#1f6e46] hover:bg-[#268253] text-[#faf4ea] font-medium rounded-lg cursor-pointer transition-colors"
                >
                  {targetBuildProp?.houses === 4 ? (
                    <Building2 className="w-3.5 h-3.5" strokeWidth={1.6} />
                  ) : (
                    <Home className="w-3.5 h-3.5" strokeWidth={1.6} />
                  )}
                  <span>
                    {targetBuildProp?.houses === 4 ? 'Build hotel' : 'Build house'}
                    {targetBuildId !== spaceId ? ` (${ZAMBIA_BOARD[targetBuildId].shortName})` : ''}
                  </span>
                </button>
              )}
              {setHouseTotal > 0 && targetSellId !== null && (
                <button
                  onClick={() => onSellHouse(targetSellId)}
                  className="py-2 px-2.5 bg-[#942622] hover:bg-[#ab2d28] text-[#faf4ea] font-medium rounded-lg cursor-pointer transition-colors"
                >
                  <span>
                    {targetSellProp?.houses === 5 ? 'Sell hotel' : 'Sell house'} (
                    <span className="font-mono-num">
                      +{formatKwacha(Math.floor((space.houseCost ?? 0) / 2))}
                    </span>
                    )
                  </span>
                </button>
              )}
              {canMortgage(state, currentPlayer.id, spaceId) && (
                <button
                  onClick={() => onMortgage(spaceId)}
                  className="flex items-center justify-center gap-1 py-2 px-2.5 bg-[#e8dfcf] hover:bg-[#dcd0ba] text-[#2b1f16] font-medium rounded-lg border border-[#8c6b48]/40 cursor-pointer transition-colors"
                >
                  <Landmark className="w-3.5 h-3.5" strokeWidth={1.6} />
                  <span>
                    Mortgage (<span className="font-mono-num">+{formatKwacha(space.mortgageValue ?? 0)}</span>)
                  </span>
                </button>
              )}
              {canUnmortgage(state, currentPlayer.id, spaceId) && (
                <button
                  onClick={() => onUnmortgage(spaceId)}
                  className="py-2 px-2.5 bg-[#244e7a] hover:bg-[#2d5f94] text-[#faf4ea] font-medium rounded-lg cursor-pointer transition-colors"
                >
                  <span>
                    Unmortgage (<span className="font-mono-num">-{formatKwacha(getUnmortgageCost(space))}</span>)
                  </span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
