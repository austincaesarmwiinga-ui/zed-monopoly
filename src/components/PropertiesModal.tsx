import React, { useMemo, useState } from 'react';
import {
  Building2,
  ChevronDown,
  ChevronRight,
  Home,
  KeyRound,
  Landmark,
  Plane,
  X,
  Zap,
} from 'lucide-react';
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
  getColorGroupHouseTotal,
  getNextBuildableSpaceInGroup,
  getNextSellableSpaceInGroup,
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

  // Track which Color Set card is currently clicked/expanded
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);

  const canUseJailPassNow =
    Boolean(onUseJailCard) &&
    !player.isBot &&
    player.inJail &&
    state.phase === 'ROLL' &&
    player.getOutOfJailCards > 0;

  // Group owned properties by color set (completed color sets sorted to top for fast building!)
  const ownedColorGroups = useMemo(() => {
    const groups = COLOR_GROUP_ORDER.map((group) => {
      const allIds = getGroupSpaceIds(group);
      const ownedInGroup = allIds
        .map((id) => ZAMBIA_BOARD[id])
        .filter((sp) => state.properties[sp.id]?.ownerId === player.id);
      if (ownedInGroup.length === 0) return null;
      const isComplete = hasFullColorSet(state, player.id, group);
      const totalHouses = getColorGroupHouseTotal(state, group);
      return {
        group,
        meta: COLOR_GROUP_META[group],
        allCount: allIds.length,
        ownedSpaces: ownedInGroup,
        isComplete,
        totalHouses,
      };
    }).filter((g): g is NonNullable<typeof g> => g !== null);

    // Completed color sets first so building/selling is immediately accessible
    return groups.sort((a, b) => Number(b.isComplete) - Number(a.isComplete));
  }, [state, player.id]);

  const ownedAirports = ownedSpaces.filter((s) => s.type === 'airport');
  const ownedUtilities = ownedSpaces.filter((s) => s.type === 'utility');

  const toggleGroup = (key: string) => {
    soundManager.playUiTick();
    setSelectedGroup((cur) => (cur === key ? null : key));
  };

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

          {/* ================= COLOR SETS & TITLE DEEDS ================= */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-[#d9c7b4] flex items-center gap-1.5">
                <Landmark className="w-3.5 h-3.5 text-[#d98a4e]" strokeWidth={1.7} />
                Title deeds by colour set
              </span>
              <span className="font-mono-num text-[11px] text-[#9c8c7c]">
                {ownedSpaces.length} owned · click a set to manage
              </span>
            </div>

            {ownedSpaces.length === 0 ? (
              <div className="rounded-xl bg-[#18100b]/80 border border-[#f5efe6]/8 px-4 py-8 text-center text-xs text-[#9c8c7c]">
                No title deeds owned yet. Roll the dice to acquire towns, airports, or utilities across Zambia.
              </div>
            ) : (
              <div className="space-y-3">
                {/* Color Set Cards */}
                {ownedColorGroups.map(({ group, meta, allCount, ownedSpaces: groupSpaces, isComplete, totalHouses }) => {
                  const isOpen = selectedGroup === group;
                  const nextBuildId = isComplete
                    ? getNextBuildableSpaceInGroup(state, player.id, group)
                    : null;
                  const nextSellId = isComplete
                    ? getNextSellableSpaceInGroup(state, player.id, group)
                    : null;
                  const nextBuildSpace = nextBuildId !== null ? ZAMBIA_BOARD[nextBuildId] : null;
                  const nextBuildProp = nextBuildId !== null ? state.properties[nextBuildId] : null;
                  const nextSellSpace = nextSellId !== null ? ZAMBIA_BOARD[nextSellId] : null;
                  const nextSellProp = nextSellId !== null ? state.properties[nextSellId] : null;
                  const houseCost = groupSpaces[0]?.houseCost ?? 0;
                  const anyMortgaged = groupSpaces.some((sp) => state.properties[sp.id]?.mortgaged);
                  const allMaxed =
                    isComplete &&
                    groupSpaces.every((sp) => (state.properties[sp.id]?.houses ?? 0) >= 5);

                  return (
                    <div
                      key={group}
                      className={`linen-tile rounded-xl border shadow-md text-[#1f1610] overflow-hidden transition-all ${
                        isComplete
                          ? 'border-[#c87d44]/85 ring-1 ring-[#c87d44]/30'
                          : 'border-[#3a2b20]'
                      }`}
                    >
                      {/* Clickable Color Set Header */}
                      <button
                        type="button"
                        onClick={() => toggleGroup(group)}
                        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left cursor-pointer transition-opacity hover:opacity-95"
                        style={{
                          backgroundColor: meta.hex,
                          color: meta.textHex,
                        }}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {isOpen ? (
                            <ChevronDown className="w-4 h-4 shrink-0 opacity-90" strokeWidth={2.2} />
                          ) : (
                            <ChevronRight className="w-4 h-4 shrink-0 opacity-90" strokeWidth={2.2} />
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-display text-sm font-bold leading-snug truncate">
                                {meta.label}
                              </span>
                              <span className="text-[10px] font-mono-num font-semibold px-1.5 py-0.5 rounded bg-black/20">
                                {groupSpaces.length}/{allCount}
                              </span>
                              {isComplete && (
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white/20">
                                  Full set
                                </span>
                              )}
                            </div>
                            <p className="text-[10.5px] opacity-90 truncate mt-0.5">
                              {groupSpaces.map((s) => s.shortName).join(' · ')}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 text-right">
                          {totalHouses > 0 && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/25 text-[10.5px] font-mono-num font-semibold">
                              <Home className="w-3 h-3" strokeWidth={2} />
                              {totalHouses}
                            </span>
                          )}
                          {isComplete && !isOpen && (
                            <span className="text-[10px] font-semibold underline underline-offset-2 opacity-90 hidden sm:inline">
                              Build / Sell
                            </span>
                          )}
                        </div>
                      </button>

                      {/* Expanded Color Set Panel: Quick 1-Tap Build House & Sell House + Individual Towns */}
                      {isOpen && (
                        <div className="p-3 space-y-3 bg-[#f4ede0]">
                          {/* Color-Set Quick Build & Sell Bar (only when full color set is owned) */}
                          {isComplete && (
                            <div className="rounded-lg bg-[#e8dfcf] border border-[#8c6b48]/35 p-2.5 space-y-2">
                              <div className="flex items-center justify-between text-[11px] text-[#4a392a]">
                                <span className="font-semibold">Colour set development</span>
                                <span className="font-mono-num">
                                  House cost: <strong>{formatKwacha(houseCost)}</strong>
                                </span>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {/* Build House / Build Hotel */}
                                <button
                                  type="button"
                                  disabled={nextBuildId === null}
                                  onClick={() => {
                                    if (nextBuildId !== null) onBuildHouse(nextBuildId);
                                  }}
                                  className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-[#1f6e46] hover:bg-[#268253] disabled:bg-[#c8bda9] disabled:text-[#6f604e] text-[#faf4ea] text-xs font-semibold cursor-pointer disabled:cursor-not-allowed transition-colors shadow-xs"
                                >
                                  {nextBuildProp?.houses === 4 ? (
                                    <Building2 className="w-3.5 h-3.5 shrink-0" strokeWidth={1.8} />
                                  ) : (
                                    <Home className="w-3.5 h-3.5 shrink-0" strokeWidth={1.8} />
                                  )}
                                  {nextBuildSpace ? (
                                    <span>
                                      {nextBuildProp?.houses === 4 ? 'Build hotel' : 'Build house'} ·{' '}
                                      <span className="font-mono-num">{formatKwacha(houseCost)}</span>
                                    </span>
                                  ) : allMaxed ? (
                                    <span>All hotels built</span>
                                  ) : anyMortgaged ? (
                                    <span>Unmortgage set first</span>
                                  ) : (
                                    <span>Need {formatKwacha(houseCost)}</span>
                                  )}
                                </button>

                                {/* Sell House / Sell Hotel (shown whenever color set has houses) */}
                                {totalHouses > 0 && (
                                  <button
                                    type="button"
                                    disabled={nextSellId === null}
                                    onClick={() => {
                                      if (nextSellId !== null) onSellHouse(nextSellId);
                                    }}
                                    className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-[#942622] hover:bg-[#ab2d28] disabled:opacity-45 text-[#faf4ea] text-xs font-semibold cursor-pointer transition-colors shadow-xs"
                                  >
                                    <span>
                                      {nextSellProp?.houses === 5 ? 'Sell hotel' : 'Sell house'} ·{' '}
                                      <span className="font-mono-num">
                                        +{formatKwacha(Math.floor(houseCost / 2))}
                                      </span>
                                    </span>
                                  </button>
                                )}
                              </div>

                              {(nextBuildSpace || nextSellSpace) && (
                                <p className="text-[10.5px] text-[#5e4733]">
                                  {nextBuildSpace && (
                                    <span>
                                      Next build: <strong>{nextBuildSpace.shortName}</strong>
                                    </span>
                                  )}
                                  {nextBuildSpace && nextSellSpace && ' · '}
                                  {nextSellSpace && (
                                    <span>
                                      Next sell: <strong>{nextSellSpace.shortName}</strong>
                                    </span>
                                  )}
                                </p>
                              )}
                            </div>
                          )}

                          {/* Individual Towns inside this Color Set */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {groupSpaces.map((sp) => {
                              const prop = state.properties[sp.id];
                              const buildable = canBuildHouse(state, player.id, sp.id);
                              const sellable = canSellHouse(state, player.id, sp.id);
                              const mortgageable = canMortgage(state, player.id, sp.id);
                              const unmortgageable = canUnmortgage(state, player.id, sp.id);

                              return (
                                <div
                                  key={sp.id}
                                  className={`rounded-lg bg-[#faf5eb] border border-[#8c6b48]/30 p-2.5 flex flex-col justify-between gap-2 ${
                                    prop.mortgaged ? 'opacity-75' : ''
                                  }`}
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                      <p className="font-display text-xs font-bold text-[#1f1610] truncate">
                                        {sp.shortName}
                                      </p>
                                      <p className="text-[10.5px] text-[#5e4733] mt-0.5">
                                        {prop.mortgaged ? (
                                          <span className="px-1.5 py-0.5 rounded bg-[#942622] text-[#faf4ea] text-[9.5px] font-semibold">
                                            Mortgaged
                                          </span>
                                        ) : prop.houses === 5 ? (
                                          <span className="text-[#942622] font-semibold">1 Hotel</span>
                                        ) : prop.houses > 0 ? (
                                          <span className="text-[#1f6e46] font-semibold">
                                            {prop.houses} House{prop.houses > 1 ? 's' : ''}
                                          </span>
                                        ) : (
                                          <span>No houses</span>
                                        )}
                                      </p>
                                    </div>
                                    <span className="font-mono-num text-[10.5px] text-[#6e5742] shrink-0">
                                      Mort {formatKwacha(sp.mortgageValue ?? 0)}
                                    </span>
                                  </div>

                                  <div className="flex flex-wrap gap-1.5 pt-1.5 border-t border-[#8c6b48]/20">
                                    {buildable && (
                                      <button
                                        onClick={() => onBuildHouse(sp.id)}
                                        className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 bg-[#1f6e46] hover:bg-[#268253] text-[#faf4ea] text-[10.5px] font-semibold rounded-md cursor-pointer transition-colors"
                                      >
                                        +{prop.houses === 4 ? 'Hotel' : 'House'}
                                      </button>
                                    )}
                                    {sellable && (
                                      <button
                                        onClick={() => onSellHouse(sp.id)}
                                        className="px-2 py-1 bg-[#e6d7be] hover:bg-[#d9c5a5] text-[#2b1f16] text-[10.5px] font-medium rounded-md border border-[#8c6b48]/40 cursor-pointer transition-colors"
                                      >
                                        Sell
                                      </button>
                                    )}
                                    {mortgageable && (
                                      <button
                                        onClick={() => onMortgage(sp.id)}
                                        className="px-2 py-1 bg-[#e8dfcf] hover:bg-[#dcd0ba] text-[#2b1f16] text-[10.5px] font-medium rounded-md border border-[#8c6b48]/40 cursor-pointer transition-colors"
                                      >
                                        Mortgage +{formatKwacha(sp.mortgageValue ?? 0)}
                                      </button>
                                    )}
                                    {unmortgageable && (
                                      <button
                                        onClick={() => onUnmortgage(sp.id)}
                                        className="flex-1 px-2 py-1 bg-[#244e7a] hover:bg-[#2d5f94] text-[#faf4ea] text-[10.5px] font-semibold rounded-md cursor-pointer transition-colors"
                                      >
                                        Redeem -{formatKwacha(getUnmortgageCost(sp))}
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}

                {/* Airports & Utilities Group Cards */}
                {(ownedAirports.length > 0 || ownedUtilities.length > 0) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    {ownedAirports.length > 0 && (
                      <div className="linen-tile rounded-xl border border-[#3a2b20] overflow-hidden text-[#1f1610]">
                        <button
                          type="button"
                          onClick={() => toggleGroup('airports')}
                          className="w-full px-3.5 py-2.5 bg-[#ded4c2] border-b border-[#8c6b48]/30 flex items-center justify-between cursor-pointer"
                        >
                          <span className="flex items-center gap-2 font-display text-sm font-bold">
                            {selectedGroup === 'airports' ? (
                              <ChevronDown className="w-4 h-4" strokeWidth={2} />
                            ) : (
                              <ChevronRight className="w-4 h-4" strokeWidth={2} />
                            )}
                            <Plane className="w-3.5 h-3.5 text-[#5e4733]" strokeWidth={1.8} />
                            Airports
                          </span>
                          <span className="font-mono-num text-[10.5px] font-semibold bg-black/10 px-1.5 py-0.5 rounded">
                            {ownedAirports.length}/4
                          </span>
                        </button>
                        {selectedGroup === 'airports' && (
                          <div className="p-2.5 space-y-2 bg-[#f4ede0]">
                            {ownedAirports.map((sp) => {
                              const prop = state.properties[sp.id];
                              const mortgageable = canMortgage(state, player.id, sp.id);
                              const unmortgageable = canUnmortgage(state, player.id, sp.id);
                              return (
                                <div
                                  key={sp.id}
                                  className="rounded-lg bg-[#faf5eb] border border-[#8c6b48]/30 px-2.5 py-2 flex items-center justify-between gap-2"
                                >
                                  <div className="min-w-0">
                                    <p className="font-display text-xs font-bold truncate">{sp.shortName}</p>
                                    {prop.mortgaged && (
                                      <span className="text-[9.5px] text-[#942622] font-semibold">Mortgaged</span>
                                    )}
                                  </div>
                                  {mortgageable && (
                                    <button
                                      onClick={() => onMortgage(sp.id)}
                                      className="px-2 py-1 bg-[#e8dfcf] hover:bg-[#dcd0ba] text-[#2b1f16] text-[10.5px] font-medium rounded-md border border-[#8c6b48]/40 cursor-pointer shrink-0"
                                    >
                                      Mortgage +{formatKwacha(sp.mortgageValue ?? 0)}
                                    </button>
                                  )}
                                  {unmortgageable && (
                                    <button
                                      onClick={() => onUnmortgage(sp.id)}
                                      className="px-2 py-1 bg-[#244e7a] hover:bg-[#2d5f94] text-[#faf4ea] text-[10.5px] font-semibold rounded-md cursor-pointer shrink-0"
                                    >
                                      Redeem -{formatKwacha(getUnmortgageCost(sp))}
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {ownedUtilities.length > 0 && (
                      <div className="linen-tile rounded-xl border border-[#3a2b20] overflow-hidden text-[#1f1610]">
                        <button
                          type="button"
                          onClick={() => toggleGroup('utilities')}
                          className="w-full px-3.5 py-2.5 bg-[#d4e0e4] border-b border-[#527c8c]/35 flex items-center justify-between cursor-pointer"
                        >
                          <span className="flex items-center gap-2 font-display text-sm font-bold">
                            {selectedGroup === 'utilities' ? (
                              <ChevronDown className="w-4 h-4" strokeWidth={2} />
                            ) : (
                              <ChevronRight className="w-4 h-4" strokeWidth={2} />
                            )}
                            <Zap className="w-3.5 h-3.5 text-[#2d5261]" strokeWidth={1.8} />
                            Utilities
                          </span>
                          <span className="font-mono-num text-[10.5px] font-semibold bg-black/10 px-1.5 py-0.5 rounded">
                            {ownedUtilities.length}/2
                          </span>
                        </button>
                        {selectedGroup === 'utilities' && (
                          <div className="p-2.5 space-y-2 bg-[#f4ede0]">
                            {ownedUtilities.map((sp) => {
                              const prop = state.properties[sp.id];
                              const mortgageable = canMortgage(state, player.id, sp.id);
                              const unmortgageable = canUnmortgage(state, player.id, sp.id);
                              return (
                                <div
                                  key={sp.id}
                                  className="rounded-lg bg-[#faf5eb] border border-[#8c6b48]/30 px-2.5 py-2 flex items-center justify-between gap-2"
                                >
                                  <div className="min-w-0">
                                    <p className="font-display text-xs font-bold truncate">{sp.shortName}</p>
                                    {prop.mortgaged && (
                                      <span className="text-[9.5px] text-[#942622] font-semibold">Mortgaged</span>
                                    )}
                                  </div>
                                  {mortgageable && (
                                    <button
                                      onClick={() => onMortgage(sp.id)}
                                      className="px-2 py-1 bg-[#e8dfcf] hover:bg-[#dcd0ba] text-[#2b1f16] text-[10.5px] font-medium rounded-md border border-[#8c6b48]/40 cursor-pointer shrink-0"
                                    >
                                      Mortgage +{formatKwacha(sp.mortgageValue ?? 0)}
                                    </button>
                                  )}
                                  {unmortgageable && (
                                    <button
                                      onClick={() => onUnmortgage(sp.id)}
                                      className="px-2 py-1 bg-[#244e7a] hover:bg-[#2d5f94] text-[#faf4ea] text-[10.5px] font-semibold rounded-md cursor-pointer shrink-0"
                                    >
                                      Redeem -{formatKwacha(getUnmortgageCost(sp))}
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
