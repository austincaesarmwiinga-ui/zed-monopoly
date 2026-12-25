import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Dices, Handshake } from 'lucide-react';
import {
  COLOR_GROUP_META,
  ZAMBIA_BOARD,
  formatKwacha,
} from '../data/zambiaBoard';
import { BoardSpace, GameState, Player, TabletopNotice } from '../types/game';
import { Dice3D, DiceThrowVector, InteractiveDiceReady } from './Dice3D';
import { TokenPiece } from './TokenPiece';

export interface MovingTokenState {
  playerId: string;
  displayPos: number;
  fromPos: number;
  stepKey: number;
  hopDurationMs: number;
  mode?: 'hop' | 'glide' | 'police';
}

export interface ActiveDiceOverlay {
  values: [number, number];
  phase: 'rolling' | 'settled';
  rollKey: number;
  throwVector?: DiceThrowVector | null;
  doublesStreak?: number;
  rollerName?: string;
}

export type BoardViewMode = '3d' | 'flat';
export type BoardCameraEffect = 'none' | 'jail' | 'build';

interface BoardProps {
  state: GameState;
  viewMode: BoardViewMode;
  diceOverlay: ActiveDiceOverlay | null;
  canInteractiveRoll: boolean;
  onInteractiveThrow: (vector: DiceThrowVector) => void;
  movingToken: MovingTokenState | null;
  cameraFocusPos: number | null;
  cameraEffect?: BoardCameraEffect;
  flyingCardDeck?: 'chance' | 'chest' | null;
  highlightedSpaceIds?: number[];
  highlightTone?: 'build' | 'sell';
  landingSpaceId: number | null;
  activeNotice: TabletopNotice | null;
  passGoPopKey: number | null;
  speedMultiplier: number;
  onSelectSpace: (spaceId: number) => void;
}

type TileSide = 'bottom' | 'left' | 'top' | 'right' | 'corner';

function getGridCoords(id: number): { row: number; col: number; side: TileSide } {
  if (id === 0) return { row: 11, col: 11, side: 'corner' };
  if (id < 10) return { row: 11, col: 11 - id, side: 'bottom' };
  if (id === 10) return { row: 11, col: 1, side: 'corner' };
  if (id < 20) return { row: 11 - (id - 10), col: 1, side: 'left' };
  if (id === 20) return { row: 1, col: 1, side: 'corner' };
  if (id < 30) return { row: 1, col: id - 20 + 1, side: 'top' };
  if (id === 30) return { row: 1, col: 11, side: 'corner' };
  return { row: id - 30 + 1, col: 11, side: 'right' };
}

/**
 * Exact center (x%, y%) of any space 0..39 on the 1.62fr + 9*1fr + 1.62fr = 12.24fr grid.
 */
function getSpaceCenterPercent(id: number): { x: number; y: number } {
  const { row, col } = getGridCoords(id);
  const total = 12.24;
  const axisCenter = (idx: number) => {
    if (idx === 1) return (0.81 / total) * 100;
    if (idx === 11) return ((total - 0.81) / total) * 100;
    return ((1.62 + (idx - 2) + 0.5) / total) * 100;
  };
  return { x: axisCenter(col), y: axisCenter(row) };
}

/**
 * Generate crisp 1-letter initials (automatically falling back to 2 letters if two players share an initial).
 */
function buildPlayerInitials(players: Player[]): Record<string, string> {
  const firstLetterCounts: Record<string, number> = {};
  for (const p of players) {
    const clean = p.name.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    const first = clean[0] || 'P';
    firstLetterCounts[first] = (firstLetterCounts[first] ?? 0) + 1;
  }

  const result: Record<string, string> = {};
  for (const p of players) {
    const clean = p.name.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    const first = clean[0] || 'P';
    if ((firstLetterCounts[first] ?? 0) > 1 && clean.length >= 2) {
      result[p.id] = clean.slice(0, 2);
    } else {
      result[p.id] = first;
    }
  }
  return result;
}

/* ================= ENGRAVED HERITAGE BOARD EMBLEMS (ZERO CLIPART) ================= */

const EngravedPlane: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M21 15.2v-1.4l-7.5-4.4V4.2a1.5 1.5 0 0 0-3 0v5.2L3 13.8v1.4l7.5-2.1v4.7L8.4 19.3V21l3.6-1 3.6 1v-1.7l-2.1-1.5v-4.7L21 15.2z"
      fill="#2b2119"
    />
  </svg>
);

const EngravedPower: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="8.5" stroke="#9e5624" strokeWidth="1.3" strokeDasharray="2 1.5" />
    <path
      d="M13 4.5 7.5 13h4.2l-.7 6.5L16.5 11h-4.2l.7-6.5z"
      fill="#b56128"
      stroke="#2b2119"
      strokeWidth="1.1"
      strokeLinejoin="round"
    />
  </svg>
);

const EngravedWater: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M12 3.5C12 3.5 6.5 10.2 6.5 14.3a5.5 5.5 0 0 0 11 0C17.5 10.2 12 3.5 12 3.5z"
      fill="#4b7b8f"
      fillOpacity="0.22"
      stroke="#274e5e"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
    <path d="M9.6 14.8a2.5 2.5 0 0 0 2.4 2.3" stroke="#274e5e" strokeWidth="1.3" strokeLinecap="round" />
  </svg>
);

const EngravedChest: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect x="3.5" y="9" width="17" height="10" rx="1.5" stroke="#265466" strokeWidth="1.5" fill="#265466" fillOpacity="0.12" />
    <path d="M4.5 9V7.5A2.5 2.5 0 0 1 7 5h10a2.5 2.5 0 0 1 2.5 2.5V9" stroke="#265466" strokeWidth="1.5" />
    <path d="M3.5 13h17" stroke="#265466" strokeWidth="1.3" />
    <rect x="10.2" y="11.2" width="3.6" height="3.6" rx="0.6" fill="#b56128" stroke="#2b2119" strokeWidth="1" />
  </svg>
);

const EngravedChance: React.FC<{ color: string; className?: string }> = ({
  color,
  className = 'w-4 h-4',
}) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <polygon
      points="12,2.2 21.8,12 12,21.8 2.2,12"
      fill="none"
      stroke={color}
      strokeWidth="1.15"
      strokeOpacity="0.55"
    />
    <text
      x="12"
      y="16.5"
      textAnchor="middle"
      fontSize="14.5"
      fontWeight="700"
      fontFamily="Fraunces, Georgia, serif"
      fill={color}
    >
      ?
    </text>
  </svg>
);

const EngravedTax: React.FC<{ luxury?: boolean; className?: string }> = ({
  luxury = false,
  className = 'w-4 h-4',
}) =>
  luxury ? (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <polygon points="12,3.5 19.5,10 12,20.5 4.5,10" fill="#b56128" fillOpacity="0.2" stroke="#6e3a16" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M4.5 10h15M12 3.5 9 10l3 10.5 3-10.5-3-6.5z" stroke="#6e3a16" strokeWidth="1.1" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M12 4v15M6.5 8h11M8.5 19h7" stroke="#2b2119" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M6.5 8 4.2 13h4.6L6.5 8zm11 0-2.3 5h4.6L17.5 8z" stroke="#2b2119" strokeWidth="1.2" strokeLinejoin="round" fill="#b56128" fillOpacity="0.2" />
    </svg>
  );

function renderSpaceIcon(space: BoardSpace, iconClass = 'w-3 h-3 sm:w-4 sm:h-4') {
  switch (space.type) {
    case 'airport':
      return <EngravedPlane className={`${iconClass} shrink-0`} />;
    case 'utility':
      return space.id === 12 ? (
        <EngravedPower className={`${iconClass} shrink-0`} />
      ) : (
        <EngravedWater className={`${iconClass} shrink-0`} />
      );
    case 'chest':
      return <EngravedChest className={`${iconClass} shrink-0`} />;
    case 'chance': {
      const qColor = space.id === 7 ? '#a8345d' : space.id === 22 ? '#23528c' : '#b55c1c';
      return <EngravedChance color={qColor} className={`${iconClass} shrink-0`} />;
    }
    case 'tax':
      return <EngravedTax luxury={space.id === 38} className={`${iconClass} shrink-0`} />;
    default:
      return null;
  }
}

/* ================= 3D MINIATURE WOODEN HOUSES & HOTELS ================= */
const MiniatureHouse: React.FC = () => (
  <svg viewBox="0 0 12 12" className="w-[7px] h-[7px] sm:w-[9px] sm:h-[9px] drop-shadow-[0_1px_1px_rgba(0,0,0,0.5)] animate-building-drop">
    <polygon points="6,1.2 11,5.2 6,6.8 1,5.2" fill="#2d9e64" />
    <polygon points="1,5.2 6,6.8 6,11 1,9.5" fill="#1b6b42" />
    <polygon points="11,5.2 6,6.8 6,11 11,9.5" fill="#134d2f" />
    <line x1="6" y1="1.2" x2="6" y2="6.8" stroke="#6ee7a8" strokeWidth="0.6" opacity="0.65" />
  </svg>
);

const MiniatureHotel: React.FC = () => (
  <svg viewBox="0 0 18 12" className="w-[11px] h-[8px] sm:w-[14px] sm:h-[10px] drop-shadow-[0_1.2px_1.5px_rgba(0,0,0,0.55)] animate-building-drop">
    <polygon points="3.5,1.5 14.5,1.5 17,5 1,5" fill="#d9423a" />
    <line x1="4" y1="1.8" x2="14" y2="1.8" stroke="#f5d08a" strokeWidth="0.8" />
    <rect x="1.5" y="5" width="9.5" height="6" fill="#a82620" />
    <rect x="11" y="5" width="5.5" height="6" fill="#751814" />
    <rect x="3.2" y="6.8" width="1.6" height="2" fill="#f7e3b5" opacity="0.8" />
    <rect x="6.2" y="6.8" width="1.6" height="2" fill="#f7e3b5" opacity="0.8" />
    <rect x="12.8" y="6.8" width="1.6" height="2" fill="#f7e3b5" opacity="0.55" />
  </svg>
);

/* ================= SCULPTED TABLETOP POLICE CRUISER FOR JAIL ESCORT ================= */
const PoliceCruiserPiece: React.FC<{ angleDeg: number; playerColor: string }> = ({
  angleDeg,
  playerColor,
}) => (
  <div
    className="relative flex items-center justify-center"
    style={{
      transform: `rotate(${angleDeg.toFixed(1)}deg)`,
      transition: 'transform 140ms ease-out',
    }}
  >
    {/* Ground shadow */}
    <span className="absolute inset-0 rounded-full bg-black/55 blur-[2px] translate-y-[3px] scale-95 pointer-events-none" />
    {/* Top-down sculpted patrol car pointing RIGHT (0deg) */}
    <svg
      viewBox="0 0 44 26"
      className="w-9 h-5.5 sm:w-12 sm:h-7 relative drop-shadow-[0_3px_5px_rgba(0,0,0,0.65)]"
      aria-label="Police escort cruiser"
    >
      {/* Wheels */}
      <rect x="7" y="1" width="7" height="3" rx="1" fill="#111113" />
      <rect x="29" y="1" width="7" height="3" rx="1" fill="#111113" />
      <rect x="7" y="22" width="7" height="3" rx="1" fill="#111113" />
      <rect x="29" y="22" width="7" height="3" rx="1" fill="#111113" />
      {/* Dark navy patrol chassis */}
      <rect x="2.5" y="3.2" width="39" height="19.6" rx="5.5" fill="#14233d" stroke="#0b1324" strokeWidth="1.2" />
      {/* White patrol doors/roof center */}
      <rect x="11" y="4.2" width="19" height="17.6" rx="2.5" fill="#f2f4f8" />
      {/* Rear windshield */}
      <path d="M9.5 6.4 L13 7.2 L13 18.8 L9.5 19.6 Z" fill="#2c4469" />
      {/* Front windshield */}
      <path d="M27.5 6.2 L32.2 7.2 L32.2 18.8 L27.5 19.8 Z" fill="#3a5987" />
      {/* Headlights */}
      <rect x="39.5" y="5.5" width="2.2" height="4" rx="1" fill="#fef3c7" />
      <rect x="39.5" y="16.5" width="2.2" height="4" rx="1" fill="#fef3c7" />
      {/* Taillights */}
      <rect x="2.2" y="5.5" width="1.8" height="3.8" rx="0.8" fill="#dc2626" />
      <rect x="2.2" y="16.7" width="1.8" height="3.8" rx="0.8" fill="#dc2626" />
      {/* Escorted player color dot on rear deck */}
      <circle cx="7" cy="13" r="2.2" fill={playerColor} stroke="#ffffff" strokeWidth="0.8" />
      {/* Flashing Red / Blue Roof Lightbar */}
      <rect x="18.2" y="5.4" width="4" height="15.2" rx="1.4" fill="#1e293b" />
      <rect x="18.6" y="6" width="3.2" height="6.4" rx="1" fill="#ef4444" className="animate-police-red" />
      <rect x="18.6" y="13.6" width="3.2" height="6.4" rx="1" fill="#3b82f6" className="animate-police-blue" />
    </svg>
  </div>
);

/* ================= OUTER-BLEED NOTCHED OWNERSHIP PENNANT WITH INITIAL ================= */
type FlagAnimPhase = 'idle' | 'retract' | 'extend';

const OwnerOuterFlag: React.FC<{
  side: TileSide;
  color: string;
  textColor: string;
  initial: string;
  ownerName: string;
  animPhase?: FlagAnimPhase;
}> = ({ side, color, textColor, initial, ownerName, animPhase = 'idle' }) => {
  const isTwoChar = initial.length > 1;
  const textSize = isTwoChar ? 'text-[5.5px] sm:text-[7px]' : 'text-[6.5px] sm:text-[8.5px]';
  const isDarkFlag = color.toLowerCase() === '#18181b';
  const edgeHighlight = isDarkFlag
    ? 'drop-shadow-[0_0_1px_rgba(245,239,230,0.55)] drop-shadow-[0_2px_3px_rgba(0,0,0,0.7)]'
    : 'drop-shadow-[0_2px_3px_rgba(0,0,0,0.65)]';

  const animClass =
    animPhase === 'retract'
      ? `animate-flag-retract-${side}`
      : animPhase === 'extend'
        ? `animate-flag-extend-${side}`
        : '';

  if (side === 'bottom') {
    return (
      <span
        className="absolute left-1/2 -translate-x-1/2 w-[78%] pointer-events-none z-25 overflow-hidden"
        style={{
          bottom: 'calc(var(--flag-out) * -1)',
          height: 'var(--flag-out)',
        }}
      >
        <span
          title={`Owned by ${ownerName}`}
          className={`w-full h-full flex items-center justify-center pb-[2px] ${edgeHighlight} ${animClass}`}
          style={{
            backgroundColor: color,
            color: textColor,
            clipPath: 'polygon(0 0, 100% 0, 100% 100%, 50% 78%, 0 100%)',
          }}
        >
          <span className={`${textSize} font-bold leading-none tracking-tight`}>{initial}</span>
        </span>
      </span>
    );
  }

  if (side === 'top') {
    return (
      <span
        className="absolute left-1/2 -translate-x-1/2 w-[78%] pointer-events-none z-25 overflow-hidden"
        style={{
          top: 'calc(var(--flag-out) * -1)',
          height: 'var(--flag-out)',
        }}
      >
        <span
          title={`Owned by ${ownerName}`}
          className={`w-full h-full flex items-center justify-center pt-[2px] ${edgeHighlight} ${animClass}`}
          style={{
            backgroundColor: color,
            color: textColor,
            clipPath: 'polygon(0 0, 50% 22%, 100% 0, 100% 100%, 0 100%)',
          }}
        >
          <span className={`${textSize} font-bold leading-none tracking-tight`}>{initial}</span>
        </span>
      </span>
    );
  }

  if (side === 'left') {
    return (
      <span
        className="absolute top-1/2 -translate-y-1/2 h-[78%] pointer-events-none z-25 overflow-hidden"
        style={{
          left: 'calc(var(--flag-out) * -1)',
          width: 'var(--flag-out)',
        }}
      >
        <span
          title={`Owned by ${ownerName}`}
          className={`w-full h-full flex items-center justify-center pl-[2px] ${edgeHighlight} ${animClass}`}
          style={{
            backgroundColor: color,
            color: textColor,
            clipPath: 'polygon(0 0, 100% 0, 100% 100%, 0 100%, 22% 50%)',
          }}
        >
          <span className={`${textSize} font-bold leading-none tracking-tight`}>{initial}</span>
        </span>
      </span>
    );
  }

  if (side === 'right') {
    return (
      <span
        className="absolute top-1/2 -translate-y-1/2 h-[78%] pointer-events-none z-25 overflow-hidden"
        style={{
          right: 'calc(var(--flag-out) * -1)',
          width: 'var(--flag-out)',
        }}
      >
        <span
          title={`Owned by ${ownerName}`}
          className={`w-full h-full flex items-center justify-center pr-[2px] ${edgeHighlight} ${animClass}`}
          style={{
            backgroundColor: color,
            color: textColor,
            clipPath: 'polygon(0 0, 100% 0, 78% 50%, 100% 100%, 0 100%)',
          }}
        >
          <span className={`${textSize} font-bold leading-none tracking-tight`}>{initial}</span>
        </span>
      </span>
    );
  }

  return null;
};

/* ================= ENGRAVED CORNER TILES ================= */
const CornerTile: React.FC<{
  space: BoardSpace;
  highlighted: boolean;
  style: React.CSSProperties;
  onClick: () => void;
}> = ({ space, highlighted, style, onClick }) => {
  return (
    <button
      type="button"
      onClick={onClick}
      style={style}
      className={`relative w-full h-full min-w-0 min-h-0 linen-tile hover:brightness-[1.03] transition-[filter,box-shadow] duration-150 overflow-hidden cursor-pointer select-none ${
        highlighted ? 'animate-tile-settle' : ''
      }`}
      title={space.name}
    >
      {space.id === 0 && (
        <div className="w-full h-full flex flex-col items-center justify-between p-1 sm:p-1.5 overflow-hidden">
          <div className="flex flex-col items-center justify-center flex-1">
            <span className="text-[4.2px] sm:text-[5.6px] font-semibold leading-[1.35] text-[#4c3b2c] text-center">
              Collect K2,000
              <br />
              as you pass
            </span>
            <span className="font-display text-xs sm:text-xl font-bold tracking-tight text-[#9e2b25] leading-none mt-0.5">
              GO
            </span>
          </div>
          <svg viewBox="0 0 60 10" className="w-[74%] h-1.5 sm:h-2 shrink-0" aria-hidden="true">
            <path d="M11 5h47" stroke="#9e2b25" strokeWidth="2.2" strokeLinecap="round" />
            <polygon points="2,5 12,1.2 12,8.8" fill="#9e2b25" />
          </svg>
        </div>
      )}

      {space.id === 10 && (
        <div className="w-full h-full relative overflow-hidden">
          <div className="absolute top-0 right-0 w-[68%] h-[68%] bg-[#c26628]/88 border-b border-l border-[#3a2b20] flex flex-col items-center justify-center p-0.5">
            <div className="w-[72%] h-[72%] bg-[#f4ede0] border border-[#3a2b20] rotate-45 flex flex-col items-center justify-center overflow-hidden relative">
              <div className="absolute inset-0 flex justify-evenly pointer-events-none">
                <span className="w-[1px] h-full bg-[#3a2b20]/80" />
                <span className="w-[1px] h-full bg-[#3a2b20]/80" />
                <span className="w-[1px] h-full bg-[#3a2b20]/80" />
              </div>
              <span className="relative z-10 bg-[#f4ede0]/95 px-0.5 font-display text-[5.2px] sm:text-[7px] font-bold text-[#2b1f16] -rotate-45">
                Jail
              </span>
            </div>
          </div>
          <span className="absolute left-0.5 sm:left-1 top-2 text-[4.8px] sm:text-[6.5px] font-semibold tracking-wide text-[#4c3b2c] tile-vertical-left">
            Just
          </span>
          <span className="absolute bottom-0.5 sm:bottom-1 left-0 right-0 text-center text-[4.8px] sm:text-[6.5px] font-semibold tracking-wide text-[#4c3b2c]">
            Visiting
          </span>
        </div>
      )}

      {space.id === 20 && (
        <div className="w-full h-full flex flex-col items-center justify-center p-1 overflow-hidden">
          <span className="text-[4.8px] sm:text-[6.8px] font-semibold text-[#4c3b2c] leading-none">
            Free
          </span>
          <svg viewBox="0 0 28 28" fill="none" className="w-4.5 h-4.5 sm:w-7 sm:h-7 my-0.5 shrink-0" aria-hidden="true">
            <circle cx="14" cy="14" r="9.5" stroke="#9e2b25" strokeWidth="1.5" />
            <circle cx="14" cy="14" r="2.2" fill="#9e2b25" />
            <path d="M14 4.5v5.5M6.2 18.5l5.4-3.2M21.8 18.5l-5.4-3.2" stroke="#9e2b25" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
          <span className="text-[4.8px] sm:text-[6.8px] font-semibold text-[#4c3b2c] leading-none">
            Parking
          </span>
        </div>
      )}

      {space.id === 30 && (
        <div className="w-full h-full flex flex-col items-center justify-center p-1 overflow-hidden">
          <span className="text-[4.8px] sm:text-[6.8px] font-semibold text-[#4c3b2c] leading-none">
            Go to
          </span>
          <svg viewBox="0 0 28 28" fill="none" className="w-4.5 h-4.5 sm:w-7 sm:h-7 my-0.5 shrink-0" aria-hidden="true">
            <path d="M14 3.8 21.5 7v6.3c0 4.6-3.1 8.4-7.5 10.4-4.4-2-7.5-5.8-7.5-10.4V7L14 3.8z" fill="#234170" fillOpacity="0.14" stroke="#234170" strokeWidth="1.5" strokeLinejoin="round" />
            <path d="M10.5 11.5h7M10.5 14.5h7M14 9v8" stroke="#234170" strokeWidth="1.3" strokeLinecap="round" />
          </svg>
          <span className="text-[4.8px] sm:text-[6.8px] font-semibold text-[#4c3b2c] leading-none">
            Jail
          </span>
        </div>
      )}
    </button>
  );
};

// Micro-offsets so 2..6 figurines share a tile cleanly
const CLUSTER_OFFSETS: Array<{ dx: number; dy: number }> = [
  { dx: 0, dy: 0 },
  { dx: -1.8, dy: 1.3 },
  { dx: 1.8, dy: 1.3 },
  { dx: -1.8, dy: -1.4 },
  { dx: 1.8, dy: -1.4 },
  { dx: 0, dy: 2.1 },
];

export const Board: React.FC<BoardProps> = ({
  state,
  viewMode,
  diceOverlay,
  canInteractiveRoll,
  onInteractiveThrow,
  movingToken,
  cameraFocusPos,
  cameraEffect = 'none',
  flyingCardDeck = null,
  highlightedSpaceIds = [],
  highlightTone = 'build',
  landingSpaceId,
  activeNotice,
  passGoPopKey,
  speedMultiplier,
  onSelectSpace,
}) => {
  const highlightSet = new Set(highlightedSpaceIds);
  const isActionSelectMode = highlightSet.size > 0;
  const currentPlayer = state.players[state.currentPlayerIndex];
  const activeDisplayPos = movingToken
    ? movingToken.displayPos
    : landingSpaceId ?? currentPlayer.position;

  const initialsByPlayer = buildPlayerInitials(state.players);
  const is3D = viewMode === '3d';

  // Track property ownership changes so traded/acquired tiles visibly retract the old owner's flag
  // into the board edge and slide the new owner's flag out!
  const prevOwnersRef = useRef<Record<number, string | null> | null>(null);
  const swapTimersRef = useRef<number[]>([]);
  const [flagSwaps, setFlagSwaps] = useState<
    Record<number, { ownerId: string; phase: 'hold' | 'retract' | 'extend'; key: number }>
  >({});

  useEffect(() => {
    const currentOwners: Record<number, string | null> = {};
    for (const [idStr, prop] of Object.entries(state.properties)) {
      currentOwners[Number(idStr)] = prop.ownerId;
    }

    if (prevOwnersRef.current === null) {
      prevOwnersRef.current = currentOwners;
      return;
    }

    const prevOwners = prevOwnersRef.current;
    const swapped: Array<{ spaceId: number; oldOwnerId: string | null; newOwnerId: string }> = [];
    for (const [idStr, newOwnerId] of Object.entries(currentOwners)) {
      const spaceId = Number(idStr);
      const oldOwnerId = prevOwners[spaceId] ?? null;
      if (newOwnerId && oldOwnerId !== newOwnerId) {
        swapped.push({ spaceId, oldOwnerId, newOwnerId });
      }
    }
    prevOwnersRef.current = currentOwners;

    if (swapped.length === 0) return;

    const now = Date.now();
    // Immediately hold old owners synchronously so staggered flags never flash the new owner early
    const initialSwaps: Record<number, { ownerId: string; phase: 'hold' | 'retract' | 'extend'; key: number }> = {};
    swapped.forEach((item, idx) => {
      if (item.oldOwnerId) {
        initialSwaps[item.spaceId] = {
          ownerId: item.oldOwnerId,
          phase: idx === 0 ? 'retract' : 'hold',
          key: now + idx,
        };
      } else {
        initialSwaps[item.spaceId] = {
          ownerId: item.newOwnerId,
          phase: 'extend',
          key: now + idx,
        };
      }
    });
    setFlagSwaps((cur) => ({ ...cur, ...initialSwaps }));

    swapped.forEach((item, idx) => {
      const stagger = idx * 140;
      if (item.oldOwnerId) {
        if (stagger > 0) {
          const tRetract = window.setTimeout(() => {
            setFlagSwaps((cur) => ({
              ...cur,
              [item.spaceId]: { ownerId: item.oldOwnerId!, phase: 'retract', key: now + idx + 50 },
            }));
          }, stagger);
          swapTimersRef.current.push(tRetract);
        }
        const tExtend = window.setTimeout(() => {
          setFlagSwaps((cur) => ({
            ...cur,
            [item.spaceId]: { ownerId: item.newOwnerId, phase: 'extend', key: now + idx + 100 },
          }));
        }, stagger + 330);
        const tClear = window.setTimeout(() => {
          setFlagSwaps((cur) => {
            if (cur[item.spaceId]?.key !== now + idx + 100) return cur;
            const next = { ...cur };
            delete next[item.spaceId];
            return next;
          });
        }, stagger + 820);
        swapTimersRef.current.push(tExtend, tClear);
      } else {
        const tClear = window.setTimeout(() => {
          setFlagSwaps((cur) => {
            if (cur[item.spaceId]?.key !== now + idx) return cur;
            const next = { ...cur };
            delete next[item.spaceId];
            return next;
          });
        }, 460);
        swapTimersRef.current.push(tClear);
      }
    });
  }, [state.properties]);

  useEffect(() => {
    return () => {
      swapTimersRef.current.forEach((id) => window.clearTimeout(id));
    };
  }, []);

  // Native-Resolution Crisp 3D Tabletop Camera:
  // Board renders at 122% native layout resolution and rests at scale(0.8197).
  // In 3D mode it rests at a warm 12° tabletop pitch with directional banking & swoops
  // for dice rolls, token hops, house builds, and Jail slams — always zooming to crisp 1:1 native pixels.
  const restTilt = is3D ? 12 : 0;
  const restShiftY = is3D ? -1.4 : 0;

  let activeTiltX = restTilt;
  let cameraStyle: React.CSSProperties = {
    transform: `perspective(1350px) rotateX(${restTilt}deg) rotateY(0deg) rotateZ(0deg) scale(0.8197) translate3d(0%, ${restShiftY}%, 0)`,
    transformOrigin: '50% 50%',
    transition: `transform ${Math.round(520 / speedMultiplier)}ms cubic-bezier(0.22, 1, 0.36, 1)`,
  };

  if (cameraFocusPos !== null) {
    const pt = getSpaceCenterPercent(cameraFocusPos);
    const panX = Math.max(-11.5, Math.min(11.5, (50 - pt.x) * 0.31));
    const panY = Math.max(-11.5, Math.min(11.5, (50 - pt.y) * 0.31));
    // Subtle 3D banking as camera tracks around the 4 sides of the board
    const bankY = is3D ? Math.max(-4.5, Math.min(4.5, (pt.x - 50) * 0.095)) : 0;
    const bankZ = is3D ? Math.max(-1.6, Math.min(1.6, (50 - pt.x) * 0.032)) : 0;
    const pitchX =
      cameraEffect === 'jail'
        ? is3D
          ? 21
          : 8
        : cameraEffect === 'build'
          ? is3D
            ? 19
            : 7
          : is3D
            ? 17.5
            : 6.5;
    activeTiltX = pitchX;
    cameraStyle = {
      transform: `perspective(1350px) rotateX(${pitchX}deg) rotateY(${bankY.toFixed(2)}deg) rotateZ(${bankZ.toFixed(2)}deg) scale(1) translate3d(${panX.toFixed(2)}%, ${panY.toFixed(2)}%, 0)`,
      transformOrigin: '50% 50%',
      transition: `transform ${Math.round(440 / speedMultiplier)}ms cubic-bezier(0.22, 1, 0.36, 1)`,
    };
  } else if (diceOverlay) {
    const rollPitch = is3D ? 15.5 : 4.5;
    activeTiltX = rollPitch;
    cameraStyle = {
      transform: `perspective(1350px) rotateX(${rollPitch}deg) rotateY(0deg) rotateZ(0deg) scale(0.86) translate3d(0%, ${is3D ? -1.8 : -0.4}%, 0)`,
      transformOrigin: '50% 50%',
      transition: `transform ${Math.round(420 / speedMultiplier)}ms cubic-bezier(0.22, 1, 0.36, 1)`,
    };
  } else if (flyingCardDeck) {
    const cardPitch = is3D ? 15 : 4;
    const cardBank = is3D ? (flyingCardDeck === 'chest' ? -3 : 3) : 0;
    activeTiltX = cardPitch;
    cameraStyle = {
      transform: `perspective(1350px) rotateX(${cardPitch}deg) rotateY(${cardBank}deg) scale(0.87) translate3d(0%, -1.2%, 0)`,
      transformOrigin: '50% 50%',
      transition: `transform ${Math.round(380 / speedMultiplier)}ms cubic-bezier(0.22, 1, 0.36, 1)`,
    };
  }

  // Group non-bankrupt players by visual position
  const visualPositions: Record<string, number> = {};
  const occupantsByPos: Record<number, Player[]> = {};
  for (const p of state.players) {
    if (p.bankrupt) continue;
    const pos = movingToken && movingToken.playerId === p.id ? movingToken.displayPos : p.position;
    visualPositions[p.id] = pos;
    if (!occupantsByPos[pos]) occupantsByPos[pos] = [];
    occupantsByPos[pos].push(p);
  }

  const noticeFrom = activeNotice?.fromPlayerId
    ? state.players.find((p) => p.id === activeNotice.fromPlayerId)
    : null;
  const noticeTo = activeNotice?.toPlayerId
    ? state.players.find((p) => p.id === activeNotice.toPlayerId)
    : null;

  return (
    <div className="w-full h-full aspect-square relative flex items-center justify-center overflow-visible">
      <div
        className={`w-[122%] h-[122%] shrink-0 aspect-square relative select-none board-wood-frame overflow-visible will-change-transform ${
          is3D ? 'board-wood-frame-3d' : ''
        } ${cameraEffect === 'jail' ? 'animate-board-jail-thud' : ''}`}
        style={cameraStyle}
      >
      <div className="monopoly-board w-full h-full relative overflow-visible">
        {/* ================= WARM COTTON-LINEN BOARD CENTER ================= */}
        <div
          style={{ gridColumn: '2 / 11', gridRow: '2 / 11' }}
          className="linen-center relative overflow-hidden flex items-center justify-center"
        >
          {/* Recessed inner hairline copper frame */}
          <div className="absolute inset-2 sm:inset-3 border border-[#8c6b48]/30 pointer-events-none" />
          <div className="absolute inset-3 sm:inset-4 border border-[#8c6b48]/15 pointer-events-none" />

          {/* Subtle engraved compass watermark in center */}
          <svg
            viewBox="0 0 200 200"
            className="absolute w-[62%] h-[62%] opacity-[0.065] pointer-events-none"
            aria-hidden="true"
          >
            <circle cx="100" cy="100" r="88" fill="none" stroke="#3a2819" strokeWidth="1" />
            <circle cx="100" cy="100" r="74" fill="none" stroke="#3a2819" strokeWidth="0.7" strokeDasharray="3 3" />
            <path d="M100 12v176M12 100h176M38 38l124 124M162 38 38 162" stroke="#3a2819" strokeWidth="0.6" />
          </svg>

          {/* Top-left stacked Community Chest card deck */}
          <div className="absolute top-[10%] left-[9%] -rotate-45 w-[25%] aspect-[1.48/1] pointer-events-none">
            <div className="w-full h-full rounded-[3px] bg-[#245163] border border-[#183845] shadow-[2px_2px_0_#d1c6b2,3.5px_3.5px_0_#9b8e78,5px_6px_10px_rgba(30,20,10,0.22)] p-1 flex items-center justify-center">
              <div className="w-full h-full border border-[#c8d9df]/45 rounded-[2px] flex flex-col items-center justify-center px-1">
                <EngravedChest className="w-3 h-3 sm:w-5 sm:h-5 opacity-90 [&_rect]:stroke-[#e6f1f5] [&_path]:stroke-[#e6f1f5]" />
                <span className="text-[4.2px] sm:text-[6.5px] font-semibold tracking-wide text-[#e8f2f5] mt-0.5 text-center leading-tight">
                  Community Chest
                </span>
              </div>
            </div>
          </div>

          {/* Bottom-right stacked Chance card deck */}
          <div className="absolute bottom-[10%] right-[9%] -rotate-45 w-[25%] aspect-[1.48/1] pointer-events-none">
            <div className="w-full h-full rounded-[3px] bg-[#b55c24] border border-[#783912] shadow-[2px_2px_0_#d1c6b2,3.5px_3.5px_0_#9b8e78,5px_6px_10px_rgba(30,20,10,0.22)] p-1 flex items-center justify-center">
              <div className="w-full h-full border border-[#fae2cc]/45 rounded-[2px] flex flex-col items-center justify-center px-1">
                <span className="font-display text-xs sm:text-lg font-bold text-[#fdf3e7] leading-none">?</span>
                <span className="text-[4.5px] sm:text-[6.8px] font-semibold tracking-wide text-[#fdf3e7] mt-0.5 leading-none">
                  Chance
                </span>
              </div>
            </div>
          </div>

          {/* Center Embossed Heritage Plaque */}
          <div
            className={`-rotate-45 flex flex-col items-center z-10 pointer-events-none transition-opacity duration-200 scale-[0.86] sm:scale-100 ${
              diceOverlay || activeNotice || canInteractiveRoll || flyingCardDeck ? 'opacity-20' : 'opacity-100'
            }`}
          >
            <span className="text-[4.5px] sm:text-[7px] font-medium tracking-[0.16em] text-[#5e4733] mb-1">
              Ten Provinces · Kwacha Edition
            </span>
            <div className="bg-[#942622] border border-[#4a1210] px-3.5 py-1 sm:px-6 sm:py-1.5 shadow-[0_4px_12px_rgba(35,18,10,0.28)] rounded-[2px]">
              <div className="border border-[#e6be8a]/55 px-2 py-0.5 sm:px-3 sm:py-0.5 text-center">
                <span className="block text-[4.8px] sm:text-[7px] font-semibold tracking-[0.26em] text-[#f2cfa0] leading-none mb-0.5">
                  ZAMBIA
                </span>
                <span className="font-display block text-xs sm:text-[22px] font-bold tracking-[0.09em] text-[#faf4ea] leading-none">
                  MONOPOLY
                </span>
              </div>
            </div>
          </div>

          {/* Free Parking Pot plaque (bottom-left of center) */}
          {state.rules.freeParkingJackpot && (
            <div className="absolute bottom-2 left-2 sm:bottom-3.5 sm:left-3.5 bg-[#f5efe2]/95 border border-[#8c6b48]/45 rounded px-1.5 py-0.5 sm:px-2 sm:py-1 text-left shadow-xs z-20 pointer-events-none">
              <p className="text-[4.8px] sm:text-[6.8px] font-medium text-[#6e5742] leading-none">
                Parking pot
              </p>
              <p className="font-mono-num text-[7px] sm:text-[10px] font-semibold text-[#1e5c3b] mt-0.5 leading-none">
                {formatKwacha(state.freeParkingPot)}
              </p>
            </div>
          )}

          {/* Non-Blocking Tabletop Event Slip (Opening Dice Roll-Off, Deal Sealed Crest, or Event Notice) */}
          {activeNotice && !diceOverlay && activeNotice.kind === 'opening_roll' && activeNotice.openingRolls ? (
            <div
              key={activeNotice.seq}
              className="absolute inset-x-3 sm:inset-x-6 top-1/2 -translate-y-1/2 z-35 pointer-events-none flex justify-center animate-sheet-rise"
            >
              <div className="w-full max-w-[265px] sm:max-w-[305px] rounded-2xl bg-[#1d130d]/97 border border-[#d98a4e]/75 px-4 py-3.5 shadow-[0_18px_42px_rgba(0,0,0,0.72),0_0_24px_rgba(200,125,68,0.24)] text-center">
                <div className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-[#2b1d14] border border-[#d98a4e]/70 mb-1.5">
                  <Dices className="w-4.5 h-4.5 text-[#f4cfa0]" strokeWidth={1.8} />
                </div>
                <p className="font-display text-sm sm:text-base font-bold tracking-wide text-[#f4cfa0] leading-tight">
                  {activeNotice.title}
                </p>
                {activeNotice.subtitle && (
                  <p className="text-[10.5px] text-[#b8a999] mt-0.5 leading-tight">
                    {activeNotice.subtitle}
                  </p>
                )}

                <div className="mt-2.5 pt-2 border-t border-[#f5efe6]/10 space-y-1.5 text-left">
                  {activeNotice.openingRolls.map((entry) => {
                    const p = state.players.find((pl) => pl.id === entry.playerId);
                    if (!p) return null;
                    return (
                      <div
                        key={entry.playerId}
                        className={`flex items-center justify-between gap-2 px-2 py-1 rounded-lg ${
                          entry.isWinner
                            ? 'bg-[#2e1f14] border border-[#d98a4e]/60'
                            : 'bg-[#140e0a]/70 border border-transparent'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: p.token.color }}
                          />
                          <span
                            className={`text-[11px] truncate ${
                              entry.isWinner ? 'font-semibold text-[#faf4ea]' : 'text-[#c7b6a4]'
                            }`}
                          >
                            {p.name}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0 font-mono-num">
                          <span className="text-[10px] text-[#9c8c7c]">
                            {entry.dice[0]}+{entry.dice[1]}
                          </span>
                          <span
                            className={`text-[11px] font-bold min-w-[20px] text-right ${
                              entry.isWinner ? 'text-[#f4cfa0]' : 'text-[#d6c6b6]'
                            }`}
                          >
                            {entry.total}
                          </span>
                          {entry.tieBreaker && (
                            <span className="text-[9.5px] text-[#d98a4e]">
                              (TB {entry.tieBreaker[0] + entry.tieBreaker[1]})
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : activeNotice && !diceOverlay && activeNotice.kind === 'trade' ? (
            <div
              key={activeNotice.seq}
              className="absolute inset-x-3 sm:inset-x-6 top-1/2 -translate-y-1/2 z-35 pointer-events-none flex justify-center animate-sheet-rise"
            >
              <div className="w-full max-w-[255px] sm:max-w-[295px] rounded-2xl bg-[#1d130d]/97 border border-[#d98a4e]/75 px-4 py-3.5 shadow-[0_18px_42px_rgba(0,0,0,0.72),0_0_24px_rgba(200,125,68,0.24)] text-center">
                <div className="flex items-center justify-center gap-3 mb-2">
                  {noticeFrom && (
                    <div className="flex flex-col items-center gap-1">
                      <TokenPiece tokenId={noticeFrom.token.id} size="sm" ringColor={noticeFrom.token.color} />
                      <span className="text-[10px] font-medium text-[#e8d9c8] truncate max-w-[70px]">
                        {noticeFrom.name}
                      </span>
                    </div>
                  )}

                  <div className="w-11 h-11 rounded-full bg-gradient-to-br from-[#d98a4e] to-[#8f491a] border-2 border-[#f4d4a4] shadow-[0_4px_14px_rgba(0,0,0,0.55)] flex items-center justify-center animate-deal-seal-stamp shrink-0">
                    <Handshake className="w-5 h-5 text-[#1a0f08]" strokeWidth={2.2} />
                  </div>

                  {noticeTo && (
                    <div className="flex flex-col items-center gap-1">
                      <TokenPiece tokenId={noticeTo.token.id} size="sm" ringColor={noticeTo.token.color} />
                      <span className="text-[10px] font-medium text-[#e8d9c8] truncate max-w-[70px]">
                        {noticeTo.name}
                      </span>
                    </div>
                  )}
                </div>

                <p className="font-display text-sm sm:text-base font-bold tracking-wide text-[#f4cfa0] leading-tight">
                  Deal Sealed
                </p>
                {activeNotice.tradeDetails ? (
                  <div className="mt-2 pt-2 border-t border-[#f5efe6]/10 space-y-1 text-left">
                    <div className="flex items-start justify-between gap-2 text-[10px] sm:text-[11px] leading-snug">
                      <span className="text-[#9c8c7c] shrink-0 font-medium">
                        {noticeFrom?.name ?? 'Sender'} gave
                      </span>
                      <span className="text-[#f5efe6] text-right font-medium">
                        {activeNotice.tradeDetails.fromSummary}
                      </span>
                    </div>
                    <div className="flex items-start justify-between gap-2 text-[10px] sm:text-[11px] leading-snug">
                      <span className="text-[#9c8c7c] shrink-0 font-medium">
                        {noticeTo?.name ?? 'Partner'} gave
                      </span>
                      <span className="text-[#f5efe6] text-right font-medium">
                        {activeNotice.tradeDetails.toSummary}
                      </span>
                    </div>
                  </div>
                ) : (
                  activeNotice.subtitle && (
                    <p className="text-[10.5px] sm:text-[11px] text-[#c7b6a4] mt-0.5 leading-tight">
                      {activeNotice.subtitle}
                    </p>
                  )
                )}
              </div>
            </div>
          ) : activeNotice && !diceOverlay && (
            <div
              key={activeNotice.seq}
              className="absolute inset-x-3 sm:inset-x-6 top-1/2 -translate-y-1/2 z-35 pointer-events-none flex justify-center animate-sheet-rise"
            >
              <div
                className={`w-full max-w-[235px] sm:max-w-[270px] rounded-xl bg-[#201610]/96 border px-3.5 py-2.5 sm:px-4 sm:py-3 shadow-[0_14px_34px_rgba(0,0,0,0.62)] text-center ${
                  activeNotice.kind === 'earned'
                    ? 'border-[#4fb87d]/60'
                    : activeNotice.kind === 'rent' || activeNotice.kind === 'paid' || activeNotice.kind === 'jail'
                      ? 'border-[#d97066]/55'
                      : 'border-[#c87d44]/55'
                }`}
              >
                {/* Payer -> Recipient Row */}
                {(noticeFrom || noticeTo) && (
                  <div className="flex items-center justify-center gap-1.5 mb-1.5">
                    {noticeFrom && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#140d09] border border-[#f5efe6]/10 text-[10px] sm:text-[11px] font-medium text-[#f5efe6]">
                        <span
                          className="w-2 h-2 rounded-full border border-white/30 shrink-0"
                          style={{ backgroundColor: noticeFrom.token.color }}
                        />
                        <span className="truncate max-w-[74px]">{noticeFrom.name}</span>
                      </span>
                    )}
                    {noticeFrom && noticeTo && (
                      <ArrowRight className="w-3 h-3 text-[#c87d44] shrink-0" strokeWidth={2} />
                    )}
                    {noticeTo && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#140d09] border border-[#f5efe6]/10 text-[10px] sm:text-[11px] font-medium text-[#f5efe6]">
                        <span
                          className="w-2 h-2 rounded-full border border-white/30 shrink-0"
                          style={{ backgroundColor: noticeTo.token.color }}
                        />
                        <span className="truncate max-w-[74px]">{noticeTo.name}</span>
                      </span>
                    )}
                  </div>
                )}

                {/* Bold Kwacha Amount */}
                {activeNotice.amount !== undefined && activeNotice.amount > 0 && (
                  <p
                    className={`font-mono-num text-base sm:text-xl font-semibold leading-tight ${
                      activeNotice.kind === 'earned'
                        ? 'text-[#6ed198]'
                        : activeNotice.kind === 'rent'
                          ? 'text-[#f2b579]'
                          : activeNotice.kind === 'paid'
                            ? 'text-[#f08078]'
                            : 'text-[#e8c693]'
                    }`}
                  >
                    {activeNotice.kind === 'earned'
                      ? `+${formatKwacha(activeNotice.amount)}`
                      : activeNotice.kind === 'paid'
                        ? `-${formatKwacha(activeNotice.amount)}`
                        : formatKwacha(activeNotice.amount)}
                  </p>
                )}

                <p className="font-display text-xs sm:text-sm font-semibold text-[#faf4ea] mt-0.5 leading-snug">
                  {activeNotice.title}
                </p>
                {activeNotice.subtitle && (
                  <p className="text-[10px] sm:text-[11px] text-[#b8a999] mt-0.5 leading-tight">
                    {activeNotice.subtitle}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* 3D Flying Card Animation lifting off Community Chest or Chance Deck */}
          {flyingCardDeck && (
            <div
              className="absolute inset-0 z-45 pointer-events-none flex items-center justify-center"
              style={{ perspective: '950px' }}
            >
              <div
                className={`w-[38%] aspect-[1.48/1] rounded-md shadow-[0_18px_36px_rgba(0,0,0,0.55)] border p-1.5 flex items-center justify-center ${
                  flyingCardDeck === 'chest'
                    ? 'bg-[#245163] border-[#c8d9df]/60 animate-card-fly-chest'
                    : 'bg-[#b55c24] border-[#fae2cc]/65 animate-card-fly-chance'
                }`}
              >
                <div className="w-full h-full border border-white/40 rounded-[3px] flex flex-col items-center justify-center">
                  {flyingCardDeck === 'chest' ? (
                    <>
                      <EngravedChest className="w-5 h-5 sm:w-7 sm:h-7 [&_rect]:stroke-[#e6f1f5] [&_path]:stroke-[#e6f1f5]" />
                      <span className="text-[7px] sm:text-[9px] font-semibold tracking-wider text-[#e8f2f5] mt-1">
                        Community Chest
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="font-display text-lg sm:text-2xl font-bold text-[#fdf3e7] leading-none">
                        ?
                      </span>
                      <span className="text-[7px] sm:text-[9px] font-semibold tracking-wider text-[#fdf3e7] mt-1">
                        Chance
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Interactive Grab, Shake & Flick Dice Stage on human's Roll turn */}
          {canInteractiveRoll && !diceOverlay && !activeNotice && !flyingCardDeck && (
            <InteractiveDiceReady
              lastDice={state.lastDice}
              onThrow={onInteractiveThrow}
            />
          )}

          {/* Real Physics 3D Ivory Dice Overlay */}
          {diceOverlay && (
            <Dice3D
              values={diceOverlay.values}
              phase={diceOverlay.phase}
              rollKey={diceOverlay.rollKey}
              speedMultiplier={speedMultiplier}
              throwVector={diceOverlay.throwVector}
              doublesStreak={diceOverlay.doublesStreak}
              rollerName={diceOverlay.rollerName}
            />
          )}
        </div>

        {/* ================= 40 BOARD TILES ================= */}
        {ZAMBIA_BOARD.map((space) => {
          const { row, col, side } = getGridCoords(space.id);
          const prop = state.properties[space.id];
          const owner = prop?.ownerId ? state.players.find((p) => p.id === prop.ownerId) : null;
          const colorMeta = space.colorGroup ? COLOR_GROUP_META[space.colorGroup] : null;
          const isCurrentHighlight = activeDisplayPos === space.id;

          if (side === 'corner') {
            return (
              <CornerTile
                key={space.id}
                space={space}
                highlighted={isCurrentHighlight}
                style={{ gridRow: row, gridColumn: col }}
                onClick={() => onSelectSpace(space.id)}
              />
            );
          }

          const isVeryLongName = space.shortName.length >= 12;
          const isLongName = space.shortName.length >= 9;
          const nameSizeClass = isVeryLongName
            ? 'text-[4px] sm:text-[5.4px] leading-[1.02] break-words'
            : isLongName
              ? 'text-[4.4px] sm:text-[5.8px] leading-[1.04] break-words'
              : 'text-[5px] sm:text-[6.6px] leading-[1.06]';

          const priceLabel = space.price
            ? formatKwacha(space.price)
            : space.taxAmount
              ? formatKwacha(space.taxAmount)
              : '';

          const renderBuildings = (vertical: boolean) => (
            <>
              {prop && prop.houses > 0 && prop.houses < 5 && (
                <div className={`flex ${vertical ? 'flex-col' : 'flex-row'} items-center justify-center gap-[1px]`}>
                  {Array.from({ length: prop.houses }).map((_, i) => (
                    <MiniatureHouse key={i} />
                  ))}
                </div>
              )}
              {prop && prop.houses === 5 && <MiniatureHotel />}
            </>
          );

          const horizontalBody = (
            <div className="flex-1 w-full min-h-0 flex flex-col items-center justify-between px-0.5 py-0.5 sm:py-1 text-center overflow-hidden">
              {side === 'top' ? (
                <>
                  <span className="font-mono-num text-[4.8px] sm:text-[6.8px] font-semibold text-[#4c3b2c] leading-none">
                    {priceLabel || '\u00A0'}
                  </span>
                  {!colorMeta && renderSpaceIcon(space, 'w-3 h-3 sm:w-4.5 sm:h-4.5')}
                  <span className={`${nameSizeClass} font-semibold text-[#1f1610] w-full`}>
                    {space.shortName}
                  </span>
                </>
              ) : (
                <>
                  <span className={`${nameSizeClass} font-semibold text-[#1f1610] w-full`}>
                    {space.shortName}
                  </span>
                  {!colorMeta && renderSpaceIcon(space, 'w-3 h-3 sm:w-4.5 sm:h-4.5')}
                  <span className="font-mono-num text-[4.8px] sm:text-[6.8px] font-semibold text-[#4c3b2c] leading-none">
                    {priceLabel || '\u00A0'}
                  </span>
                </>
              )}
            </div>
          );

          const verticalBody = (
            <div className="w-full h-full flex flex-col items-center justify-between py-0.5 px-0.5 sm:py-1 sm:px-1 text-center overflow-hidden">
              <span className={`${nameSizeClass} font-semibold text-[#1f1610]`}>
                {space.shortName}
              </span>
              {!colorMeta && renderSpaceIcon(space, 'w-3 h-3 sm:w-4 sm:h-4')}
              <span className="font-mono-num text-[4.8px] sm:text-[6.8px] font-semibold text-[#4c3b2c] leading-none">
                {priceLabel || '\u00A0'}
              </span>
            </div>
          );

          const isActionTarget = highlightSet.has(space.id);
          const swapState = flagSwaps[space.id];
          const displayedFlagOwner = swapState
            ? state.players.find((p) => p.id === swapState.ownerId) ?? owner
            : owner;

          return (
            <button
              key={space.id}
              type="button"
              onClick={() => onSelectSpace(space.id)}
              style={{ gridRow: row, gridColumn: col }}
              className={`relative w-full h-full min-w-0 min-h-0 linen-tile hover:brightness-[1.04] transition-[filter,box-shadow,opacity] duration-150 cursor-pointer overflow-visible ${
                swapState?.phase === 'extend'
                  ? 'animate-tile-trade-flash z-25'
                  : isActionTarget
                    ? highlightTone === 'sell'
                      ? 'animate-tile-sell-pulse z-25'
                      : 'animate-tile-build-pulse z-25'
                    : isActionSelectMode
                      ? 'opacity-55'
                      : isCurrentHighlight
                        ? 'animate-tile-settle'
                        : ''
              } ${prop?.mortgaged && !isActionTarget ? 'opacity-65' : ''}`}
              title={
                isActionTarget
                  ? highlightTone === 'sell'
                    ? `Sell house on ${space.name}`
                    : `Build house on ${space.name}`
                  : `${space.name}${space.price ? ` — ${formatKwacha(space.price)}` : ''}`
              }
            >
              {/* Outer-bleed notched ownership pennant bearing player initial (animates in/out on trade!) */}
              {displayedFlagOwner && (
                <OwnerOuterFlag
                  key={swapState ? `${displayedFlagOwner.id}-${swapState.phase}-${swapState.key}` : displayedFlagOwner.id}
                  side={side}
                  color={displayedFlagOwner.token.color}
                  textColor={displayedFlagOwner.token.textColor ?? '#ffffff'}
                  initial={
                    initialsByPlayer[displayedFlagOwner.id] ??
                    displayedFlagOwner.name[0]?.toUpperCase() ??
                    'P'
                  }
                  ownerName={displayedFlagOwner.name}
                  animPhase={swapState?.phase === 'hold' ? 'idle' : (swapState?.phase ?? 'idle')}
                />
              )}

              <div className="w-full h-full overflow-hidden">
                {side === 'bottom' && (
                  <div className="w-full h-full flex flex-col">
                    {colorMeta && (
                      <div
                        className="shrink-0 w-full h-[23%] border-b border-[#2b1f16]/80 flex items-center justify-center shadow-[inset_0_-1px_2px_rgba(0,0,0,0.2)]"
                        style={{ backgroundColor: colorMeta.hex }}
                      >
                        {renderBuildings(false)}
                      </div>
                    )}
                    {horizontalBody}
                  </div>
                )}

                {side === 'top' && (
                  <div className="w-full h-full flex flex-col">
                    {horizontalBody}
                    {colorMeta && (
                      <div
                        className="shrink-0 w-full h-[23%] border-t border-[#2b1f16]/80 flex items-center justify-center shadow-[inset_0_1px_2px_rgba(0,0,0,0.2)]"
                        style={{ backgroundColor: colorMeta.hex }}
                      >
                        {renderBuildings(false)}
                      </div>
                    )}
                  </div>
                )}

                {side === 'left' && (
                  <div className="w-full h-full flex flex-row-reverse">
                    {colorMeta && (
                      <div
                        className="shrink-0 w-[23%] h-full border-l border-[#2b1f16]/80 flex flex-col items-center justify-center shadow-[inset_1px_0_2px_rgba(0,0,0,0.2)]"
                        style={{ backgroundColor: colorMeta.hex }}
                      >
                        {renderBuildings(true)}
                      </div>
                    )}
                    <div className="flex-1 min-w-0 h-full tile-vertical-left">{verticalBody}</div>
                  </div>
                )}

                {side === 'right' && (
                  <div className="w-full h-full flex flex-row">
                    {colorMeta && (
                      <div
                        className="shrink-0 w-[23%] h-full border-r border-[#2b1f16]/80 flex flex-col items-center justify-center shadow-[inset_-1px_0_2px_rgba(0,0,0,0.2)]"
                        style={{ backgroundColor: colorMeta.hex }}
                      >
                        {renderBuildings(true)}
                      </div>
                    )}
                    <div className="flex-1 min-w-0 h-full tile-vertical-right">{verticalBody}</div>
                  </div>
                )}
              </div>

              {prop?.mortgaged && (
                <span className="absolute inset-0 flex items-center justify-center pointer-events-none z-10">
                  <span className="bg-[#7c231e]/92 text-[#faf4ea] text-[4.8px] sm:text-[6px] font-semibold px-1 py-0.5 rounded-[2px] -rotate-12">
                    Mortgaged
                  </span>
                </span>
              )}
            </button>
          );
        })}

        {/* ================= SCULPTED METAL FIGURINES LAYER ================= */}
        <div
          className="absolute inset-0 pointer-events-none z-30"
          style={{ transformStyle: 'preserve-3d' }}
        >
          {state.players
            .filter((p) => !p.bankrupt)
            .map((p) => {
              const pos = visualPositions[p.id];
              const center = getSpaceCenterPercent(pos);
              const siblings = occupantsByPos[pos] ?? [p];
              const idxInTile = siblings.findIndex((s) => s.id === p.id);
              const offset =
                siblings.length > 1
                  ? CLUSTER_OFFSETS[idxInTile % CLUSTER_OFFSETS.length]
                  : { dx: 0, dy: 0 };
              const isMoving = movingToken?.playerId === p.id;
              const isPolice = isMoving && movingToken.mode === 'police';
              const isGliding = isMoving && (movingToken.mode === 'glide' || isPolice);
              const isHopping = isMoving && !isGliding;
              const isActive = p.id === currentPlayer.id;

              const moveTransMs = isGliding
                ? movingToken.hopDurationMs
                : isMoving
                  ? Math.round(movingToken.hopDurationMs * 0.86)
                  : 260;
              const moveEasing = isGliding ? 'linear' : 'cubic-bezier(0.25, 0.46, 0.45, 0.94)';
              // Stand figurines upright relative to the tilted 3D tabletop
              const counterTilt = is3D ? Math.min(18, activeTiltX) : 0;

              let policeAngleDeg = 0;
              if (isPolice && movingToken) {
                const fromCenter = getSpaceCenterPercent(movingToken.fromPos);
                const dx = center.x - fromCenter.x;
                const dy = center.y - fromCenter.y;
                if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) {
                  policeAngleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
                }
              }

              return (
                <div
                  key={p.id}
                  style={{
                    left: `${(center.x + offset.dx).toFixed(2)}%`,
                    top: `${(center.y + offset.dy).toFixed(2)}%`,
                    transform: `translate3d(-50%, -50%, ${is3D ? '4px' : '0px'}) rotateX(${(-counterTilt).toFixed(1)}deg)`,
                    transformOrigin: '50% 85%',
                    transition: `left ${moveTransMs}ms ${moveEasing}, top ${moveTransMs}ms ${moveEasing}, transform 420ms cubic-bezier(0.22, 1, 0.36, 1)`,
                    zIndex: isMoving ? 40 : isActive ? 35 : 30,
                    willChange: 'left, top, transform',
                  }}
                  className="absolute"
                >
                  <div
                    key={isHopping ? `hop-${movingToken.stepKey}` : isPolice ? 'police' : isGliding ? 'gliding' : 'idle'}
                    style={
                      isHopping
                        ? ({ '--hop-ms': `${movingToken.hopDurationMs}ms` } as React.CSSProperties)
                        : undefined
                    }
                    className={`relative flex items-center justify-center ${
                      isHopping ? 'animate-token-arc' : isGliding && !isPolice ? 'token-glide-lift' : ''
                    }`}
                  >
                    {isPolice ? (
                      <PoliceCruiserPiece angleDeg={policeAngleDeg} playerColor={p.token.color} />
                    ) : (
                      <TokenPiece
                        tokenId={p.token.id}
                        size="sm"
                        jumping={isHopping}
                        showShadow
                        ringColor={p.token.color}
                        className="sm:w-8 sm:h-8"
                      />
                    )}
                  </div>
                </div>
              );
            })}
        </div>

        {/* ================= PASS GO SALARY SLIP ================= */}
        {passGoPopKey && (
          <div
            key={passGoPopKey}
            style={{ left: '91%', top: '85%' }}
            className="absolute z-50 pointer-events-none animate-go-pop whitespace-nowrap px-2.5 py-1 rounded bg-[#1b4a32] text-[#f5efe6] font-mono-num font-semibold text-[11px] sm:text-xs border border-[#c87d44]/75 shadow-lg"
          >
            +K2,000 · GO
          </div>
        )}
      </div>
      </div>
    </div>
  );
};
