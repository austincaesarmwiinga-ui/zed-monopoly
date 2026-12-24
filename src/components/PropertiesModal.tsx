import React, { useMemo } from 'react';
import { KeyRound, Minus, Plus, X } from 'lucide-react';
import {
  COLOR_GROUP_META,
  ZAMBIA_BOARD,
  formatKwacha,
  getGroupSpaceIds,
} from '../data/zambiaBoard';
import {
  canBuildHouse,
  canMortgage,
  canSellHouse,
  canUnmortgage,
  getUnmortgageCost,
  hasFullColorSet,
} from '../engine/gameEngine';
import { ColorGroup, GameState } from '../types/game';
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

const COLOR_GROUP_ORDER: ColorGroup[] = [
  'brown',
  'lightblue',
  'pink',
  'orange',
  'red',
  'yellow',
  'green',
  'darkblue',
];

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

  // Group properties quietly by color set, completed sets first, followed by airports & utilities
  const sections = useMemo(() => {
    const colorSections: Array<{
      key: string;
      label: string;
      countText: string;
      isComplete: boolean;
      spaces: typeof ownedSpaces;
    }> = COLOR_GROUP_ORDER.map((group) => {
      const ids = getGroupSpaceIds(group);
      const owned = ids
        .map((id) => ZAMBIA_BOARD[id])
        .filter((sp) => state.properties[sp.id]?.ownerId === player.id);
      if (owned.length === 0) return null;
      const isComplete = hasFullColorSet(state, player.id, group);
      return {
        key: group as string,
        label: COLOR_GROUP_META[group].label,
        countText: `${owned.length}/${ids.length}`,
        isComplete,
        spaces: owned,
      };
    })
      .filter((s): s is NonNullable<typeof s> => s !== null)
      .sort((a, b) => Number(b.isComplete) - Number(a.isComplete));

    const airports = ownedSpaces.filter((s) => s.type === 'airport');
    if (airports.length > 0) {
      colorSections.push({
        key: 'airports',
        label: 'Airports',
        countText: `${airports.length}/4`,
        isComplete: airports.length === 4,
        spaces: airports,
      });
    }

    const utilities = ownedSpaces.filter((s) => s.type === 'utility');
    if (utilities.length > 0) {
      colorSections.push({
        key: 'utilities',
        label: 'Utilities',
        countText: `${utilities.length}/2`,
        isComplete: utilities.length === 2,
        spaces: utilities,
      });
    }

    return colorSections;
  }, [state, player.id, ownedSpaces.length]);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-[#1b130e] border border-[#f5efe6]/12 rounded-2xl shadow-[0_24px_56px_rgba(0,0,0,0.7)] w-full max-w-md max-h-[82dvh] flex flex-col overflow-hidden animate-sheet-rise"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Minimal Header */}
        <div className="px-4 py-3 border-b border-[#f5efe6]/8 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-8 h-8 rounded-lg bg-[#130d09] border flex items-center justify-center shrink-0"
              style={{ borderColor: player.token.color }}
            >
              <TokenPiece tokenId={player.token.id} size="xs" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-sm font-medium text-[#faf4ea] leading-tight truncate">
                {player.name}&apos;s deeds
              </h3>
              <p className="text-[11px] text-[#9c8c7c] font-mono-num mt-0.5">
                {ownedSpaces.length} owned · {formatKwacha(player.cash)}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 text-[#9c8c7c] hover:text-[#faf4ea] hover:bg-[#f5efe6]/8 rounded-lg cursor-pointer transition-colors"
            aria-label="Close deeds"
          >
            <X className="w-4 h-4" strokeWidth={1.6} />
          </button>
        </div>

        {/* Scrollable Minimal List */}
        <div className="p-3 overflow-y-auto thin-scroll space-y-3.5">
          {/* Get Out of Jail Free pass — only shown if held */}
          {player.getOutOfJailCards > 0 && (
            <div className="px-3 py-2 rounded-xl bg-[#140e0a] border border-[#f5efe6]/8 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <KeyRound className="w-3.5 h-3.5 text-[#d99b52] shrink-0" strokeWidth={1.6} />
                <span className="text-xs font-medium text-[#f5efe6] truncate">
                  Get Out of Jail Free
                  {player.getOutOfJailCards > 1 ? ` ×${player.getOutOfJailCards}` : ''}
                </span>
              </div>
              {canUseJailPassNow ? (
                <button
                  type="button"
                  onClick={() => {
                    soundManager.playUiTick();
                    onUseJailCard?.();
                    onClose();
                  }}
                  className="px-2.5 py-1 rounded-lg bg-[#244e7a] hover:bg-[#2d5f94] text-[#faf4ea] text-[11px] font-medium cursor-pointer transition-colors shrink-0"
                >
                  Use
                </button>
              ) : (
                <span className="text-[11px] text-[#8c7b6b] shrink-0">Saved</span>
              )}
            </div>
          )}

          {ownedSpaces.length === 0 ? (
            <p className="text-xs text-[#8c7b6b] py-10 text-center">No deeds owned yet</p>
          ) : (
            sections.map((section) => (
              <div key={section.key} className="space-y-1.5">
                <div className="flex items-center justify-between px-1 text-[11px] text-[#9c8c7c]">
                  <span className="font-medium text-[#c9b8a6]">{section.label}</span>
                  <span className="font-mono-num">
                    {section.isComplete && section.key !== 'airports' && section.key !== 'utilities'
                      ? 'Full set'
                      : section.countText}
                  </span>
                </div>

                <div className="space-y-1">
                  {section.spaces.map((sp) => {
                    const prop = state.properties[sp.id];
                    const colorHex = sp.colorGroup
                      ? COLOR_GROUP_META[sp.colorGroup].hex
                      : sp.type === 'airport'
                        ? '#9c8f80'
                        : '#527c8c';
                    const buildable = canBuildHouse(state, player.id, sp.id);
                    const sellable = canSellHouse(state, player.id, sp.id);
                    const mortgageable = canMortgage(state, player.id, sp.id);
                    const unmortgageable = canUnmortgage(state, player.id, sp.id);

                    return (
                      <div
                        key={sp.id}
                        className={`px-3 py-2 rounded-xl bg-[#140e0a] border border-[#f5efe6]/8 flex items-center justify-between gap-2 ${
                          prop.mortgaged ? 'opacity-70' : ''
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
                            <p className="text-[10.5px] text-[#8c7b6b] leading-tight mt-0.5">
                              {prop.mortgaged ? (
                                <span className="text-[#d47a72]">Mortgaged</span>
                              ) : prop.houses === 5 ? (
                                <span className="text-[#e3867e]">Hotel</span>
                              ) : prop.houses > 0 ? (
                                <span className="text-[#6ed198]">
                                  {prop.houses} house{prop.houses > 1 ? 's' : ''}
                                </span>
                              ) : (
                                <span className="font-mono-num">{formatKwacha(sp.price ?? 0)}</span>
                              )}
                            </p>
                          </div>
                        </div>

                        {/* Compact Inline Actions */}
                        <div className="flex items-center gap-1 shrink-0">
                          {sellable && (
                            <button
                              type="button"
                              onClick={() => onSellHouse(sp.id)}
                              title={`Sell ${prop.houses === 5 ? 'hotel' : 'house'} (+${formatKwacha(Math.floor((sp.houseCost ?? 0) / 2))})`}
                              className="w-7 h-7 rounded-lg bg-[#241812] hover:bg-[#381d1a] border border-[#f5efe6]/10 text-[#e8a49c] flex items-center justify-center cursor-pointer transition-colors"
                              aria-label={`Sell house on ${sp.shortName}`}
                            >
                              <Minus className="w-3.5 h-3.5" strokeWidth={1.8} />
                            </button>
                          )}
                          {buildable && (
                            <button
                              type="button"
                              onClick={() => onBuildHouse(sp.id)}
                              title={`Build ${prop.houses === 4 ? 'hotel' : 'house'} (${formatKwacha(sp.houseCost ?? 0)})`}
                              className="w-7 h-7 rounded-lg bg-[#1d3b2b] hover:bg-[#236b44] border border-[#4fb87d]/35 text-[#8be3b0] hover:text-[#faf4ea] flex items-center justify-center cursor-pointer transition-colors"
                              aria-label={`Build house on ${sp.shortName}`}
                            >
                              <Plus className="w-3.5 h-3.5" strokeWidth={1.8} />
                            </button>
                          )}
                          {mortgageable && (
                            <button
                              type="button"
                              onClick={() => onMortgage(sp.id)}
                              className="px-2 py-1 rounded-lg bg-[#231912] hover:bg-[#2f2218] border border-[#f5efe6]/10 text-[10.5px] text-[#c9b8a6] hover:text-[#faf4ea] cursor-pointer transition-colors"
                            >
                              Mortgage
                            </button>
                          )}
                          {unmortgageable && (
                            <button
                              type="button"
                              onClick={() => onUnmortgage(sp.id)}
                              className="px-2 py-1 rounded-lg bg-[#244e7a] hover:bg-[#2d5f94] text-[10.5px] font-medium text-[#faf4ea] cursor-pointer transition-colors"
                            >
                              Redeem · <span className="font-mono-num">{formatKwacha(getUnmortgageCost(sp))}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
