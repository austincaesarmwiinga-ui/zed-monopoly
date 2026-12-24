import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Cpu, KeyRound, Lock } from 'lucide-react';
import { COLOR_GROUP_META, ZAMBIA_BOARD, formatKwacha } from '../data/zambiaBoard';
import { GameState, Player } from '../types/game';
import { TokenPiece } from './TokenPiece';

interface PlayerHudCardProps {
  player: Player;
  state: GameState;
  isActive: boolean;
  cashDelta?: number | null;
  compact?: boolean;
  slim?: boolean;
  isOffline?: boolean;
  tradeSelectable?: boolean;
  tradePickingActive?: boolean;
  onSelectForTrade?: (playerId: string) => void;
}

function getOwnedSwatchColors(state: GameState, playerId: string): string[] {
  const colors: string[] = [];
  for (const sp of ZAMBIA_BOARD) {
    const prop = state.properties[sp.id];
    if (prop?.ownerId !== playerId) continue;
    if (sp.colorGroup) {
      colors.push(COLOR_GROUP_META[sp.colorGroup].hex);
    } else if (sp.type === 'airport') {
      colors.push('#a89b8c');
    } else if (sp.type === 'utility') {
      colors.push('#527c8c');
    }
  }
  return colors;
}

/** Smoothly counts a player's Kwacha balance up or down over ~620ms with direction cue */
function useRollingCash(targetCash: number) {
  const [displayCash, setDisplayCash] = useState(targetCash);
  const [trend, setTrend] = useState<'up' | 'down' | null>(null);
  const [bumpKey, setBumpKey] = useState(0);
  const currentRef = useRef(targetCash);

  useEffect(() => {
    const startVal = currentRef.current;
    if (startVal === targetCash) return;

    const dir: 'up' | 'down' = targetCash > startVal ? 'up' : 'down';
    setTrend(dir);
    setBumpKey((k) => k + 1);

    const durationMs = 620;
    const startTime = performance.now();
    let rafId = 0;

    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      const val = Math.round(startVal + (targetCash - startVal) * eased);
      currentRef.current = val;
      setDisplayCash(val);
      if (t < 1) {
        rafId = requestAnimationFrame(step);
      } else {
        currentRef.current = targetCash;
        setDisplayCash(targetCash);
      }
    };

    rafId = requestAnimationFrame(step);

    const clearTimer = window.setTimeout(() => {
      setTrend(null);
    }, 1050);

    return () => {
      cancelAnimationFrame(rafId);
      window.clearTimeout(clearTimer);
    };
  }, [targetCash]);

  return { displayCash, trend, bumpKey };
}

export const PlayerHudCard: React.FC<PlayerHudCardProps> = ({
  player,
  state,
  isActive,
  cashDelta,
  compact = false,
  slim = false,
  isOffline = false,
  tradeSelectable = false,
  tradePickingActive = false,
  onSelectForTrade,
}) => {
  const ownedColors = getOwnedSwatchColors(state, player.id);
  const { displayCash, trend, bumpKey } = useRollingCash(player.cash);

  const tradeCardClasses = tradeSelectable
    ? 'border-[#d98a4e] bg-[#2c1e15] hover:bg-[#38261a] opacity-100 cursor-pointer animate-trade-target-pulse z-20'
    : tradePickingActive
      ? 'opacity-45'
      : '';

  const handleCardClick = () => {
    if (tradeSelectable && onSelectForTrade) {
      onSelectForTrade(player.id);
    }
  };

  const balanceColorClass =
    trend === 'up'
      ? 'text-[#6ed198]'
      : trend === 'down'
        ? 'text-[#f08078]'
        : isActive
          ? 'text-[#f2cfa0]'
          : 'text-[#e2c291]';

  const balanceBumpClass =
    trend === 'up'
      ? 'animate-cash-bump-up'
      : trend === 'down'
        ? 'animate-cash-bump-down'
        : '';

  const plaqueTrendBorder =
    trend === 'up'
      ? 'border-[#4fb87d] shadow-[0_0_0_1px_rgba(79,184,125,0.45)]'
      : trend === 'down'
        ? 'border-[#d96b62] shadow-[0_0_0_1px_rgba(217,107,98,0.45)]'
        : isActive
          ? 'border-[#d98a4e]'
          : 'border-[#f5efe6]/10';

  // Portrait top-bar compact card
  if (compact) {
    return (
      <div
        role={tradeSelectable ? 'button' : undefined}
        tabIndex={tradeSelectable ? 0 : undefined}
        onClick={handleCardClick}
        onKeyDown={(e) => {
          if (tradeSelectable && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            handleCardClick();
          }
        }}
        title={tradeSelectable ? `Trade with ${player.name}` : undefined}
        className={`relative flex items-center gap-2 rounded-lg border transition-[transform,background-color,border-color,opacity,padding] duration-250 shrink-0 ${
          isActive
            ? 'bg-[#322218] px-3 py-2 scale-[1.06] z-10 shadow-[0_8px_20px_rgba(0,0,0,0.5)]'
            : 'bg-[#211711]/88 px-2 py-1.5 scale-[0.95] opacity-75'
        } ${plaqueTrendBorder} ${tradeCardClasses} ${player.bankrupt ? 'opacity-35 grayscale' : ''}`}
      >
        <div
          className={`rounded-md bg-[#18100b] border flex items-center justify-center shrink-0 relative transition-[width,height] duration-200 ${
            isActive ? 'w-8 h-8' : 'w-6.5 h-6.5'
          }`}
          style={{ borderColor: isActive ? player.token.color : 'rgba(245,239,230,0.14)' }}
        >
          <TokenPiece tokenId={player.token.id} size={isActive ? 'sm' : 'xs'} />
          {player.inJail && (
            <span
              title="In Jail"
              className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-[#9e3f1c] text-[#faf4ea] flex items-center justify-center"
            >
              <Lock className="w-2 h-2" />
            </span>
          )}
          {player.getOutOfJailCards > 0 && (
            <span
              title={`${player.getOutOfJailCards} Get Out of Jail Free pass${player.getOutOfJailCards > 1 ? 'es' : ''}`}
              className="absolute -bottom-1 -left-1 px-1 h-3.5 rounded-full bg-[#382716] border border-[#d99b52]/70 text-[#f2cfa0] flex items-center justify-center gap-0.5 text-[8px] font-mono-num font-semibold"
            >
              <KeyRound className="w-2 h-2" strokeWidth={2.2} />
              {player.getOutOfJailCards > 1 && player.getOutOfJailCards}
            </span>
          )}
        </div>

        <div className="min-w-0 max-w-[88px]">
          <div className="flex items-center gap-1">
            <span
              className="w-2 h-2 rounded-full shrink-0 border border-white/30"
              style={{ backgroundColor: player.token.color }}
            />
            <span
              className={`truncate leading-tight ${
                isActive ? 'text-xs font-semibold text-[#faf4ea]' : 'text-[10.5px] font-medium text-[#d8c8b8]'
              }`}
            >
              {player.name}
            </span>
          </div>
          <div
            key={bumpKey}
            className={`font-mono-num font-semibold leading-tight mt-0.5 flex items-center gap-0.5 transition-colors duration-200 ${
              isActive ? 'text-xs' : 'text-[10.5px]'
            } ${balanceColorClass} ${balanceBumpClass}`}
          >
            {trend === 'up' && <ArrowUp className="w-2.5 h-2.5 shrink-0" strokeWidth={2.5} />}
            {trend === 'down' && <ArrowDown className="w-2.5 h-2.5 shrink-0" strokeWidth={2.5} />}
            <span>{formatKwacha(displayCash)}</span>
          </div>
          {ownedColors.length > 0 && (
            <div className="flex items-center gap-[2px] mt-1 flex-wrap max-w-[78px]">
              {ownedColors.slice(0, 8).map((hex, i) => (
                <span
                  key={i}
                  className="w-1.5 h-1.5 rounded-[1px]"
                  style={{ backgroundColor: hex }}
                />
              ))}
              {ownedColors.length > 8 && (
                <span className="text-[8px] text-[#b8a999] font-mono-num">
                  +{ownedColors.length - 8}
                </span>
              )}
            </div>
          )}
        </div>

        {cashDelta != null && cashDelta !== 0 && (
          <span
            className={`absolute -bottom-5 left-1/2 -translate-x-1/2 font-mono-num text-[11px] font-semibold whitespace-nowrap px-1.5 py-0.5 rounded bg-[#18100b]/95 border border-[#f5efe6]/15 flex items-center gap-0.5 pointer-events-none z-30 ${
              cashDelta > 0
                ? 'text-[#6ed198] animate-cash-delta-up'
                : 'text-[#f08078] animate-cash-delta-down'
            }`}
          >
            {cashDelta > 0 ? (
              <>
                <ArrowUp className="w-2.5 h-2.5" strokeWidth={2.5} />+{formatKwacha(cashDelta)}
              </>
            ) : (
              <>
                <ArrowDown className="w-2.5 h-2.5" strokeWidth={2.5} />-{formatKwacha(Math.abs(cashDelta))}
              </>
            )}
          </span>
        )}
      </div>
    );
  }

  // Phone-landscape slim right-rail plaque (fits up to 6 players cleanly on 360-400px tall phones)
  if (slim) {
    return (
      <div
        role={tradeSelectable ? 'button' : undefined}
        tabIndex={tradeSelectable ? 0 : undefined}
        onClick={handleCardClick}
        onKeyDown={(e) => {
          if (tradeSelectable && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            handleCardClick();
          }
        }}
        title={tradeSelectable ? `Trade with ${player.name}` : undefined}
        className={`relative w-full rounded-lg border transition-[transform,background-color,border-color,opacity,padding] duration-250 origin-right ${
          isActive
            ? 'bg-[#322218] px-2.5 py-1.5 scale-[1.04] z-10 shadow-[0_8px_18px_rgba(0,0,0,0.52)]'
            : 'bg-[#201610]/85 px-2 py-1 scale-[0.95] opacity-75'
        } ${plaqueTrendBorder} ${tradeCardClasses} ${player.bankrupt ? 'opacity-35 grayscale' : ''}`}
      >
        {isActive && (
          <span
            className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r"
            style={{ backgroundColor: player.token.color }}
          />
        )}
        <div className="flex items-center gap-2">
          <div
            className={`rounded-md bg-[#18100b] border flex items-center justify-center shrink-0 relative ${
              isActive ? 'w-8 h-8' : 'w-6.5 h-6.5'
            }`}
            style={{ borderColor: isActive ? player.token.color : 'rgba(245,239,230,0.12)' }}
          >
            <TokenPiece tokenId={player.token.id} size={isActive ? 'sm' : 'xs'} />
            {player.inJail && (
              <span
                title="In Jail"
                className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-[#9e3f1c] text-[#faf4ea] flex items-center justify-center"
              >
                <Lock className="w-2 h-2" />
              </span>
            )}
            {player.getOutOfJailCards > 0 && (
              <span
                title={`${player.getOutOfJailCards} Get Out of Jail Free pass${player.getOutOfJailCards > 1 ? 'es' : ''}`}
                className="absolute -bottom-1 -left-1 px-1 h-3.5 rounded-full bg-[#382716] border border-[#d99b52]/70 text-[#f2cfa0] flex items-center justify-center gap-0.5 text-[8px] font-mono-num font-semibold"
              >
                <KeyRound className="w-2 h-2" strokeWidth={2.2} />
                {player.getOutOfJailCards > 1 && player.getOutOfJailCards}
              </span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1">
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0 border border-white/30"
                style={{ backgroundColor: player.token.color }}
              />
              <span
                className={`truncate leading-tight ${
                  isActive ? 'text-[11px] font-semibold text-[#faf4ea]' : 'text-[10px] font-medium text-[#d8c8b8]'
                }`}
              >
                {player.name}
              </span>
            </div>
            <div
              key={bumpKey}
              className={`font-mono-num font-semibold leading-tight mt-0.5 flex items-center gap-0.5 transition-colors duration-200 ${
                isActive ? 'text-xs' : 'text-[10.5px]'
              } ${balanceColorClass} ${balanceBumpClass}`}
            >
              {trend === 'up' && <ArrowUp className="w-2.5 h-2.5 shrink-0" strokeWidth={2.5} />}
              {trend === 'down' && <ArrowDown className="w-2.5 h-2.5 shrink-0" strokeWidth={2.5} />}
              <span>{formatKwacha(displayCash)}</span>
            </div>
            {ownedColors.length > 0 && (
              <div className="flex items-center gap-[2px] mt-1 flex-wrap">
                {ownedColors.slice(0, 10).map((hex, i) => (
                  <span
                    key={i}
                    className="w-1.5 h-1.5 rounded-[1px]"
                    style={{ backgroundColor: hex }}
                  />
                ))}
                {ownedColors.length > 10 && (
                  <span className="font-mono-num text-[8px] text-[#b3a291]">
                    +{ownedColors.length - 10}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {cashDelta != null && cashDelta !== 0 && (
          <span
            className={`absolute -left-1.5 -translate-x-full top-1/2 -translate-y-1/2 font-mono-num text-[10px] font-semibold whitespace-nowrap px-1.5 py-0.5 rounded bg-[#160f0a] border shadow-lg flex items-center gap-0.5 pointer-events-none z-30 ${
              cashDelta > 0
                ? 'text-[#6ed198] border-[#4fb87d]/50 animate-cash-delta-up'
                : 'text-[#f08078] border-[#d96b62]/50 animate-cash-delta-down'
            }`}
          >
            {cashDelta > 0 ? (
              <>
                <ArrowUp className="w-2.5 h-2.5" strokeWidth={2.5} />+{formatKwacha(cashDelta)}
              </>
            ) : (
              <>
                <ArrowDown className="w-2.5 h-2.5" strokeWidth={2.5} />-{formatKwacha(Math.abs(cashDelta))}
              </>
            )}
          </span>
        )}
      </div>
    );
  }

  // Standard desktop landscape right-rail plaque
  return (
    <div
      role={tradeSelectable ? 'button' : undefined}
      tabIndex={tradeSelectable ? 0 : undefined}
      onClick={handleCardClick}
      onKeyDown={(e) => {
        if (tradeSelectable && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          handleCardClick();
        }
      }}
      title={tradeSelectable ? `Trade with ${player.name}` : undefined}
      className={`relative w-full rounded-xl border transition-[transform,background-color,border-color,opacity,padding,box-shadow] duration-250 origin-right ${
        isActive
          ? 'bg-[#322218] px-3.5 py-3 scale-[1.09] -translate-x-1.5 z-10 shadow-[0_14px_30px_rgba(0,0,0,0.58)]'
          : 'bg-[#201610]/85 px-2.5 py-2 scale-[0.94] opacity-72'
      } ${plaqueTrendBorder} ${tradeCardClasses} ${player.bankrupt ? 'opacity-35 grayscale' : ''}`}
    >
      {isActive && (
        <span
          className="absolute left-0 top-2.5 bottom-2.5 w-[3.5px] rounded-r"
          style={{ backgroundColor: player.token.color }}
        />
      )}

      <div className="flex items-center gap-2.5">
        <div
          className={`rounded-lg bg-[#18100b] border flex items-center justify-center shrink-0 relative transition-[width,height] duration-200 ${
            isActive ? 'w-11 h-11' : 'w-8.5 h-8.5'
          }`}
          style={{ borderColor: isActive ? player.token.color : 'rgba(245,239,230,0.12)' }}
        >
          <TokenPiece tokenId={player.token.id} size={isActive ? 'md' : 'sm'} />
          {player.isBot && (
            <span
              title="AI Player"
              className="absolute -right-1 -bottom-1 w-4 h-4 rounded-full bg-[#2a1d15] border border-[#f5efe6]/20 flex items-center justify-center"
            >
              <Cpu className="w-2.5 h-2.5 text-[#c8b6a3]" />
            </span>
          )}
          {player.inJail && (
            <span
              title="In Jail"
              className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#9e3f1c] text-[#faf4ea] flex items-center justify-center"
            >
              <Lock className="w-2.5 h-2.5" />
            </span>
          )}
          {player.getOutOfJailCards > 0 && (
            <span
              title={`${player.getOutOfJailCards} Get Out of Jail Free pass${player.getOutOfJailCards > 1 ? 'es' : ''}`}
              className="absolute -bottom-1 -left-1 px-1 h-4 rounded-full bg-[#382716] border border-[#d99b52]/70 text-[#f2cfa0] flex items-center justify-center gap-0.5 text-[9px] font-mono-num font-semibold"
            >
              <KeyRound className="w-2.5 h-2.5" strokeWidth={2.2} />
              {player.getOutOfJailCards > 1 && player.getOutOfJailCards}
            </span>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-1">
            <span
              className={`truncate flex items-center gap-1.5 ${
                isActive ? 'text-[13px] font-semibold text-[#faf4ea]' : 'text-xs font-medium text-[#d8c8b8]'
              }`}
            >
              <span
                className="w-2 h-2 rounded-full shrink-0 border border-white/30"
                style={{ backgroundColor: player.token.color }}
              />
              <span className="truncate">{player.name}</span>
            </span>
            {isOffline && (
              <span className="text-[9.5px] text-[#c77d76] shrink-0">Offline</span>
            )}
            {!isOffline && player.isBot && !isActive && (
              <span className="text-[9.5px] text-[#9c8c7c] shrink-0">
                {player.botDifficulty === 'hard'
                  ? 'Hard'
                  : player.botDifficulty === 'easy'
                    ? 'Easy'
                    : 'Med'}
              </span>
            )}
            {isActive && (
              <span
                className="w-2 h-2 rounded-full shrink-0 bg-[#e69a55]"
                title="Active turn"
              />
            )}
          </div>

          <div
            key={bumpKey}
            className={`font-mono-num font-semibold mt-0.5 flex items-center gap-1 transition-colors duration-200 ${
              isActive ? 'text-sm sm:text-[15px]' : 'text-xs'
            } ${balanceColorClass} ${balanceBumpClass}`}
          >
            {trend === 'up' && <ArrowUp className="w-3.5 h-3.5 shrink-0" strokeWidth={2.5} />}
            {trend === 'down' && <ArrowDown className="w-3.5 h-3.5 shrink-0" strokeWidth={2.5} />}
            <span>{formatKwacha(displayCash)}</span>
          </div>
        </div>
      </div>

      {ownedColors.length > 0 && (
        <div className="flex items-center gap-1 mt-2 pt-1.5 border-t border-[#f5efe6]/8 flex-wrap">
          {ownedColors.slice(0, 12).map((hex, i) => (
            <span
              key={i}
              className="w-2 h-2 rounded-[2px] border border-black/30"
              style={{ backgroundColor: hex }}
            />
          ))}
          {ownedColors.length > 12 && (
            <span className="font-mono-num text-[10px] text-[#b3a291]">
              +{ownedColors.length - 12}
            </span>
          )}
        </div>
      )}

      {cashDelta != null && cashDelta !== 0 && (
        <span
          className={`absolute -left-2 -translate-x-full top-1/2 -translate-y-1/2 font-mono-num text-xs font-semibold whitespace-nowrap px-2 py-0.5 rounded-md bg-[#160f0a] border shadow-lg flex items-center gap-0.5 pointer-events-none z-30 ${
            cashDelta > 0
              ? 'text-[#6ed198] border-[#4fb87d]/50 animate-cash-delta-up'
              : 'text-[#f08078] border-[#d96b62]/50 animate-cash-delta-down'
          }`}
        >
          {cashDelta > 0 ? (
            <>
              <ArrowUp className="w-3 h-3" strokeWidth={2.5} />+{formatKwacha(cashDelta)}
            </>
          ) : (
            <>
              <ArrowDown className="w-3 h-3" strokeWidth={2.5} />-{formatKwacha(Math.abs(cashDelta))}
            </>
          )}
        </span>
      )}
    </div>
  );
};
