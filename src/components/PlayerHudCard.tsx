import React from 'react';
import { Cpu } from 'lucide-react';
import { formatKwacha } from '../data/zambiaBoard';
import { Player } from '../types/game';
import { TokenPiece } from './TokenPiece';

interface PlayerHudCardProps {
  player: Player;
  isActive: boolean;
  cashDelta?: number | null;
  compact?: boolean;
}

export const PlayerHudCard: React.FC<PlayerHudCardProps> = ({
  player,
  isActive,
  cashDelta,
  compact = false,
}) => {
  if (compact) {
    return (
      <div
        className={`relative flex flex-col items-center shrink-0 transition-transform ${
          isActive ? 'scale-105 z-10' : 'opacity-85'
        } ${player.bankrupt ? 'opacity-40 grayscale' : ''}`}
      >
        <div
          className="w-9 h-9 rounded-full bg-white border-2 shadow flex items-center justify-center -mb-2 z-10 relative p-0.5"
          style={{ borderColor: player.token.color }}
        >
          <TokenPiece tokenId={player.token.id} size="sm" />
          {player.isBot && (
            <span className="absolute -right-1 -bottom-0.5 w-3.5 h-3.5 rounded-full bg-white border border-neutral-400 flex items-center justify-center">
              <Cpu className="w-2.5 h-2.5 text-neutral-700" />
            </span>
          )}
        </div>
        <div
          className="px-2.5 pt-2 pb-0.5 rounded-t-md text-white text-[10px] font-black tracking-tight shadow-xs max-w-[76px] truncate"
          style={{ backgroundColor: player.token.color }}
        >
          {player.name}
        </div>
        <div className="bg-white px-2 py-0.5 rounded-b-md shadow text-[10px] font-black text-neutral-900 w-full text-center border-x border-b border-neutral-200">
          {formatKwacha(player.cash)}
        </div>
        {cashDelta != null && cashDelta !== 0 && (
          <span
            className={`absolute -bottom-4 left-1/2 -translate-x-1/2 text-xs font-black whitespace-nowrap drop-shadow-[0_1px_1px_rgba(0,0,0,0.85)] animate-cash-delta pointer-events-none z-30 ${
              cashDelta > 0 ? 'text-emerald-300' : 'text-red-500'
            }`}
          >
            {cashDelta > 0 ? `+${formatKwacha(cashDelta)}` : `-${formatKwacha(Math.abs(cashDelta))}`}
          </span>
        )}
      </div>
    );
  }

  return (
    <div
      className={`relative flex flex-col items-end transition-transform duration-200 ${
        isActive ? 'scale-105 -translate-x-1 z-10' : 'opacity-90'
      } ${player.bankrupt ? 'opacity-40 grayscale' : ''}`}
    >
      {/* Sculpted 3D token perched above ribbon */}
      <div className="relative mr-3 -mb-3 z-10">
        <div
          className={`w-12 h-12 rounded-full bg-white border-[3px] shadow-md flex items-center justify-center p-1 ${
            isActive ? 'ring-2 ring-white' : ''
          }`}
          style={{ borderColor: player.token.color }}
        >
          <TokenPiece tokenId={player.token.id} size="md" />
        </div>
        {player.isBot && (
          <span
            title="AI Bot"
            className="absolute -right-1.5 bottom-0 w-5 h-5 rounded-full bg-white border border-neutral-400 shadow-xs flex items-center justify-center"
          >
            <Cpu className="w-3 h-3 text-neutral-700" />
          </span>
        )}
      </div>

      {/* Colored notched ribbon */}
      <div
        className="w-28 sm:w-32 pl-4 pr-2.5 pt-3 pb-1 text-right text-white font-black text-xs tracking-wide shadow-md truncate"
        style={{
          backgroundColor: player.token.color,
          clipPath: 'polygon(10% 0, 100% 0, 100% 100%, 10% 100%, 0 50%)',
        }}
      >
        {player.name}
      </div>

      {/* Crisp white Kwacha balance bar underneath */}
      <div className="w-24 sm:w-28 bg-white/95 rounded-b-lg px-2.5 py-0.5 text-center shadow-md border-x border-b border-black/10 mr-0.5">
        <span className="text-xs font-black text-neutral-900 tracking-tight">
          {formatKwacha(player.cash)}
        </span>
      </div>

      {/* Floating animated cash delta */}
      {cashDelta != null && cashDelta !== 0 && (
        <span
          className={`absolute -bottom-3 right-2 text-sm font-black whitespace-nowrap drop-shadow-[0_2px_2px_rgba(0,0,0,0.85)] animate-cash-delta pointer-events-none z-30 ${
            cashDelta > 0 ? 'text-emerald-300' : 'text-red-500'
          }`}
        >
          {cashDelta > 0 ? `+${formatKwacha(cashDelta)}` : `-${formatKwacha(Math.abs(cashDelta))}`}
        </span>
      )}
    </div>
  );
};
