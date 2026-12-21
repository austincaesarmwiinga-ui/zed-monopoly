import React from 'react';
import {
  COLOR_GROUP_META,
  ZAMBIA_BOARD,
  formatKwacha,
} from '../data/zambiaBoard';
import { BoardSpace, GameState, Player } from '../types/game';
import { Dice3D } from './Dice3D';
import { TokenPiece } from './TokenPiece';

export interface MovingTokenState {
  playerId: string;
  displayPos: number;
  fromPos: number;
  stepKey: number;
  hopDurationMs: number;
}

export interface ActiveDiceOverlay {
  values: [number, number];
  phase: 'rolling' | 'settled';
  rollKey: number;
}

interface BoardProps {
  state: GameState;
  diceOverlay: ActiveDiceOverlay | null;
  movingToken: MovingTokenState | null;
  cameraFocusPos: number | null;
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

/* Crisp classic Monopoly-style vector icons */
const PlaneIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
    <path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z" />
  </svg>
);

const BulbIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={className}>
    <path
      d="M9 18h6M10 21h4M12 2a7 7 0 0 0-4 12.74V16a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-1.26A7 7 0 0 0 12 2z"
      fill="#fde047"
      stroke="#111"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const FaucetIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={className}>
    <path
      d="M4 10h9a4 4 0 0 1 4 4v2h-3v-2a1 1 0 0 0-1-1H4v-3zm4-4h6M11 6v4"
      fill="#e0f2fe"
      stroke="#111"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M15.5 18.5c0 1.2-1 2-1.5 2s-1.5-.8-1.5-2c0-.9 1.5-2.5 1.5-2.5s1.5 1.6 1.5 2.5z"
      fill="#38bdf8"
      stroke="#111"
      strokeWidth="1.2"
    />
  </svg>
);

const ChestIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={className}>
    <rect x="3" y="8" width="18" height="12" rx="2" fill="#38bdf8" stroke="#111" strokeWidth="1.7" />
    <path d="M3 12h18" stroke="#111" strokeWidth="1.7" />
    <path d="M5 8V6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v2" fill="#7dd3fc" stroke="#111" strokeWidth="1.7" />
    <rect x="10" y="10.5" width="4" height="3.5" rx="0.5" fill="#facc15" stroke="#111" strokeWidth="1.4" />
  </svg>
);

const ChanceQuestionIcon: React.FC<{ color: string; className?: string }> = ({
  color,
  className = 'w-4 h-4',
}) => (
  <svg viewBox="0 0 24 24" className={className}>
    <text
      x="12"
      y="19"
      textAnchor="middle"
      fontSize="21"
      fontWeight="900"
      fontFamily="Georgia, serif"
      fill={color}
      stroke="#111"
      strokeWidth="1"
    >
      ?
    </text>
  </svg>
);

const TaxIcon: React.FC<{ luxury?: boolean; className?: string }> = ({
  luxury = false,
  className = 'w-4 h-4',
}) =>
  luxury ? (
    <svg viewBox="0 0 24 24" className={className}>
      <circle cx="12" cy="14" r="6" fill="none" stroke="#ca8a04" strokeWidth="2.5" />
      <polygon points="12,3 16,7 12,10 8,7" fill="#38bdf8" stroke="#111" strokeWidth="1.4" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" className={className}>
      <polygon points="12,4 20,12 12,20 4,12" fill="#111" />
      <polygon points="12,8 16,12 12,16 8,12" fill="#d5e8d4" />
    </svg>
  );

function renderSpaceIcon(space: BoardSpace, iconClass = 'w-3 h-3 sm:w-4.5 sm:h-4.5') {
  switch (space.type) {
    case 'airport':
      return <PlaneIcon className={`${iconClass} text-neutral-900 shrink-0`} />;
    case 'utility':
      return space.id === 12 ? (
        <BulbIcon className={`${iconClass} shrink-0`} />
      ) : (
        <FaucetIcon className={`${iconClass} shrink-0`} />
      );
    case 'chest':
      return <ChestIcon className={`${iconClass} shrink-0`} />;
    case 'chance': {
      const qColor = space.id === 7 ? '#e11d74' : space.id === 22 ? '#2563eb' : '#f97316';
      return <ChanceQuestionIcon color={qColor} className={`${iconClass} shrink-0`} />;
    }
    case 'tax':
      return <TaxIcon luxury={space.id === 38} className={`${iconClass} shrink-0`} />;
    default:
      return null;
  }
}

const OwnerPennant: React.FC<{ side: TileSide; color: string; ownerName: string }> = ({
  side,
  color,
  ownerName,
}) => {
  if (side === 'left') {
    return (
      <span
        title={`Owned by ${ownerName}`}
        className="absolute -left-2.5 top-1/2 -translate-y-1/2 w-2.5 h-[62%] pointer-events-none z-20 shadow-xs"
        style={{
          backgroundColor: color,
          clipPath: 'polygon(100% 0, 0 20%, 35% 50%, 0 80%, 100% 100%)',
        }}
      />
    );
  }
  if (side === 'right') {
    return (
      <span
        title={`Owned by ${ownerName}`}
        className="absolute -right-2.5 top-1/2 -translate-y-1/2 w-2.5 h-[62%] pointer-events-none z-20 shadow-xs"
        style={{
          backgroundColor: color,
          clipPath: 'polygon(0 0, 100% 20%, 65% 50%, 100% 80%, 0 100%)',
        }}
      />
    );
  }
  if (side === 'top') {
    return (
      <span
        title={`Owned by ${ownerName}`}
        className="absolute -top-2.5 left-1/2 -translate-x-1/2 h-2.5 w-[62%] pointer-events-none z-20 shadow-xs"
        style={{
          backgroundColor: color,
          clipPath: 'polygon(0 100%, 20% 0, 50% 35%, 80% 0, 100% 100%)',
        }}
      />
    );
  }
  if (side === 'bottom') {
    return (
      <span
        title={`Owned by ${ownerName}`}
        className="absolute -bottom-2.5 left-1/2 -translate-x-1/2 h-2.5 w-[62%] pointer-events-none z-20 shadow-xs"
        style={{
          backgroundColor: color,
          clipPath: 'polygon(0 0, 20% 100%, 50% 65%, 80% 100%, 100% 0)',
        }}
      />
    );
  }
  return null;
};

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
      className={`relative w-full h-full min-w-0 min-h-0 bg-[#d5e8d4] hover:bg-[#e3f2e2] transition-colors overflow-hidden cursor-pointer select-none ${
        highlighted ? 'animate-tile-pulse bg-[#edf7dc]' : ''
      }`}
      title={space.name}
    >
      {space.id === 0 && (
        <div className="w-full h-full flex flex-col items-center justify-between p-1 overflow-hidden">
          <div className="flex flex-col items-center justify-center flex-1">
            <span className="text-[4.8px] sm:text-[6.2px] font-extrabold uppercase tracking-tight leading-tight text-neutral-900 text-center">
              Collect K2,000
              <br />
              Salary as you pass
            </span>
            <span className="text-xs sm:text-lg font-black tracking-tight text-neutral-900 leading-none mt-0.5">
              GO
            </span>
          </div>
          <svg viewBox="0 0 60 12" className="w-[78%] h-2 sm:h-2.5 shrink-0">
            <polygon
              points="2,6 15,1 15,4.2 58,4.2 58,7.8 15,7.8 15,11"
              fill="#dc2626"
              stroke="#111"
              strokeWidth="1.5"
            />
          </svg>
        </div>
      )}

      {space.id === 10 && (
        <div className="w-full h-full relative overflow-hidden">
          <div className="absolute top-0 right-0 w-[68%] h-[68%] bg-[#f97316] border-b-[1.5px] border-l-[1.5px] border-neutral-900 flex flex-col items-center justify-center p-0.5">
            <div className="w-[72%] h-[72%] bg-white border-[1.5px] border-neutral-900 rotate-45 flex flex-col items-center justify-center overflow-hidden relative">
              <div className="absolute inset-0 flex justify-evenly pointer-events-none">
                <span className="w-[1.5px] h-full bg-neutral-900" />
                <span className="w-[1.5px] h-full bg-neutral-900" />
                <span className="w-[1.5px] h-full bg-neutral-900" />
              </div>
              <span className="relative z-10 bg-white/95 px-0.5 text-[5px] sm:text-[7px] font-black text-neutral-900 -rotate-45">
                JAIL
              </span>
            </div>
          </div>
          <span className="absolute left-0.5 sm:left-1 top-2 text-[5px] sm:text-[7px] font-black tracking-wider text-neutral-900 tile-vertical-left">
            JUST
          </span>
          <span className="absolute bottom-0.5 sm:bottom-1 left-0 right-0 text-center text-[5px] sm:text-[7px] font-black tracking-wider text-neutral-900">
            VISITING
          </span>
        </div>
      )}

      {space.id === 20 && (
        <div className="w-full h-full flex flex-col items-center justify-center p-0.5 overflow-hidden">
          <span className="text-[5.5px] sm:text-[7.5px] font-black uppercase tracking-tight text-neutral-900 leading-none">
            FREE
          </span>
          <svg viewBox="0 0 36 22" className="w-5 h-3.5 sm:w-8 sm:h-5 my-0.5 shrink-0">
            <rect x="4" y="9" width="28" height="8" rx="3" fill="#dc2626" stroke="#111" strokeWidth="1.6" />
            <path d="M9 9l3-5h12l3 5" fill="#ef4444" stroke="#111" strokeWidth="1.6" />
            <circle cx="10" cy="18" r="2.8" fill="#111" />
            <circle cx="26" cy="18" r="2.8" fill="#111" />
          </svg>
          <span className="text-[5.5px] sm:text-[7.5px] font-black uppercase tracking-tight text-neutral-900 leading-none">
            PARKING
          </span>
        </div>
      )}

      {space.id === 30 && (
        <div className="w-full h-full flex flex-col items-center justify-center p-0.5 overflow-hidden">
          <span className="text-[5.5px] sm:text-[7.5px] font-black uppercase tracking-tight text-neutral-900 leading-none">
            GO TO
          </span>
          <svg viewBox="0 0 28 28" className="w-4.5 h-4.5 sm:w-7 sm:h-7 my-0.5 shrink-0">
            <circle cx="14" cy="14" r="11" fill="#2563eb" stroke="#111" strokeWidth="1.7" />
            <polygon
              points="14,6 16.2,11 21.5,11.5 17.5,15 18.8,20.2 14,17.4 9.2,20.2 10.5,15 6.5,11.5 11.8,11"
              fill="#facc15"
              stroke="#111"
              strokeWidth="1.1"
            />
          </svg>
          <span className="text-[5.5px] sm:text-[7.5px] font-black uppercase tracking-tight text-neutral-900 leading-none">
            JAIL
          </span>
        </div>
      )}
    </button>
  );
};

// Clean micro-offsets so 2..6 sculpted figurines stand neatly beside each other on the same space
const CLUSTER_OFFSETS: Array<{ dx: number; dy: number }> = [
  { dx: 0, dy: 0 },
  { dx: -1.9, dy: 1.4 },
  { dx: 1.9, dy: 1.4 },
  { dx: -1.9, dy: -1.6 },
  { dx: 1.9, dy: -1.6 },
  { dx: 0, dy: 2.3 },
];

export const Board: React.FC<BoardProps> = ({
  state,
  diceOverlay,
  movingToken,
  cameraFocusPos,
  passGoPopKey,
  speedMultiplier,
  onSelectSpace,
}) => {
  const currentPlayer = state.players[state.currentPlayerIndex];
  const activeDisplayPos = movingToken ? movingToken.displayPos : currentPlayer.position;

  // Dynamic GPU-only Camera Zoom & Pan (fixed transform-origin avoids layout lag!)
  let cameraStyle: React.CSSProperties = {
    transform: 'perspective(1100px) rotateX(0deg) scale(1) translate3d(0%, 0%, 0)',
    transformOrigin: '50% 50%',
    transition: `transform ${Math.round(450 / speedMultiplier)}ms cubic-bezier(0.22, 1, 0.36, 1)`,
    willChange: 'transform',
  };

  if (cameraFocusPos !== null) {
    const pt = getSpaceCenterPercent(cameraFocusPos);
    const panX = Math.max(-15, Math.min(15, (50 - pt.x) * 0.38));
    const panY = Math.max(-15, Math.min(15, (50 - pt.y) * 0.38));
    cameraStyle = {
      transform: `perspective(1100px) rotateX(9deg) scale(1.32) translate3d(${panX}%, ${panY}%, 0)`,
      transformOrigin: '50% 50%',
      transition: `transform ${Math.round(320 / speedMultiplier)}ms cubic-bezier(0.22, 1, 0.36, 1)`,
      willChange: 'transform',
    };
  }

  // Group non-bankrupt players by their visual position so shared tiles cluster neatly
  const visualPositions: Record<string, number> = {};
  const occupantsByPos: Record<number, Player[]> = {};
  for (const p of state.players) {
    if (p.bankrupt) continue;
    const pos = movingToken && movingToken.playerId === p.id ? movingToken.displayPos : p.position;
    visualPositions[p.id] = pos;
    if (!occupantsByPos[pos]) occupantsByPos[pos] = [];
    occupantsByPos[pos].push(p);
  }

  // Swooshing curved motion trail between previous tile & current hopping tile
  const trailCoords =
    movingToken && movingToken.fromPos !== movingToken.displayPos
      ? (() => {
          const from = getSpaceCenterPercent(movingToken.fromPos);
          const to = getSpaceCenterPercent(movingToken.displayPos);
          const mx = (from.x + to.x) / 2;
          const my = (from.y + to.y) / 2 - 4.5; // Arc upward for 3D jump trail
          return { from, to, mx, my };
        })()
      : null;

  return (
    <div className="w-full h-full aspect-square relative select-none" style={cameraStyle}>
      <div className="monopoly-board w-full h-full relative">
        {/* Classic Mint-Green Center */}
        <div
          style={{ gridColumn: '2 / 11', gridRow: '2 / 11' }}
          className="bg-[#cde6d0] relative overflow-hidden flex items-center justify-center"
        >
          {/* Top-left Community Chest card slot */}
          <div className="absolute top-[10%] left-[9%] -rotate-45 w-[26%] aspect-[1.45/1] border-2 border-dashed border-neutral-800/75 bg-[#53b7e8]/25 p-1 flex flex-col items-center justify-center rounded-sm">
            <div className="w-full h-full bg-[#38a3d8] border-[1.5px] border-white/90 flex flex-col items-center justify-center p-0.5 shadow-xs">
              <ChestIcon className="w-3.5 h-3.5 sm:w-6 sm:h-6" />
              <span className="text-[4.5px] sm:text-[7px] font-black uppercase tracking-wider text-white mt-0.5 text-center leading-none">
                Community Chest
              </span>
            </div>
          </div>

          {/* Bottom-right Chance card slot */}
          <div className="absolute bottom-[10%] right-[9%] -rotate-45 w-[26%] aspect-[1.45/1] border-2 border-dashed border-neutral-800/75 bg-[#f97316]/25 p-1 flex flex-col items-center justify-center rounded-sm">
            <div className="w-full h-full bg-[#f58220] border-[1.5px] border-white/90 flex flex-col items-center justify-center p-0.5 shadow-xs">
              <ChanceQuestionIcon color="#ffffff" className="w-4 h-4 sm:w-7 sm:h-7" />
              <span className="text-[5px] sm:text-[7.5px] font-black uppercase tracking-wider text-white leading-none">
                Chance
              </span>
            </div>
          </div>

          {/* Classic Diagonal Red MONOPOLY Ribbon */}
          <div className="-rotate-45 flex flex-col items-center z-10 pointer-events-none">
            <span className="text-[4.5px] sm:text-[7.5px] font-bold tracking-wider text-neutral-900 mb-0.5">
              ◆ Fast-Dealing Property Trading Game ◆
            </span>
            <div className="bg-[#d62828] border-[2px] border-neutral-900 px-3 py-0.5 sm:px-6 sm:py-1.5 shadow-[3px_3px_0px_rgba(0,0,0,0.28)]">
              <div className="border border-white/75 px-1.5 py-0.5 sm:px-2.5 sm:py-0.5 text-center">
                <span className="block text-[5px] sm:text-[7.5px] font-black tracking-[0.28em] text-amber-200 uppercase leading-none mb-0.5">
                  ZAMBIA EDITION
                </span>
                <span className="block text-xs sm:text-xl font-black tracking-[0.12em] text-white uppercase leading-none drop-shadow-[1px_2px_0px_rgba(0,0,0,0.45)]">
                  MONOPOLY
                </span>
              </div>
            </div>
          </div>

          {/* Free Parking Pot pill (bottom-left of center) */}
          {state.rules.freeParkingJackpot && (
            <div className="absolute bottom-1.5 left-1.5 sm:bottom-2.5 sm:left-2.5 bg-white/90 border border-neutral-900 rounded px-1.5 py-0.5 sm:px-2 sm:py-1 text-center shadow-xs z-20">
              <p className="text-[5.5px] sm:text-[7.5px] font-bold uppercase text-neutral-500 leading-none">
                Parking Pot
              </p>
              <p className="text-[8px] sm:text-[10.5px] font-black text-emerald-800 mt-0.5 leading-none">
                {formatKwacha(state.freeParkingPot)}
              </p>
            </div>
          )}

          {/* True 6-Sided 3D Ivory Dice Overlay */}
          {diceOverlay && (
            <Dice3D
              values={diceOverlay.values}
              phase={diceOverlay.phase}
              rollKey={diceOverlay.rollKey}
              speedMultiplier={speedMultiplier}
            />
          )}
        </div>

        {/* 40 Board Tiles */}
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

          const isLongName = space.shortName.length >= 11;
          const nameSizeClass = isLongName
            ? 'text-[4.4px] sm:text-[5.8px] tracking-tighter'
            : 'text-[5px] sm:text-[6.6px] tracking-tight';

          const priceLabel = space.price
            ? formatKwacha(space.price)
            : space.taxAmount
              ? `PAY ${formatKwacha(space.taxAmount)}`
              : '';

          const renderBuildings = (vertical: boolean) => (
            <>
              {prop && prop.houses > 0 && prop.houses < 5 && (
                <div className={`flex ${vertical ? 'flex-col' : 'flex-row'} items-center justify-center gap-[1px]`}>
                  {Array.from({ length: prop.houses }).map((_, i) => (
                    <span
                      key={i}
                      className="w-1.5 h-1.5 bg-emerald-400 border border-neutral-950 rounded-[1px]"
                    />
                  ))}
                </div>
              )}
              {prop && prop.houses === 5 && (
                <span
                  className={`${
                    vertical ? 'w-1.5 h-2.5' : 'w-2.5 h-1.5'
                  } bg-red-600 border border-neutral-950 rounded-[1px]`}
                />
              )}
            </>
          );

          const horizontalBody = (
            <div className="flex-1 w-full min-h-0 flex flex-col items-center justify-between px-0.5 py-0.5 sm:py-1 text-center overflow-hidden">
              {side === 'top' ? (
                <>
                  <span className="text-[5px] sm:text-[7px] font-extrabold text-neutral-900 leading-none">
                    {priceLabel || '\u00A0'}
                  </span>
                  {!colorMeta && renderSpaceIcon(space, 'w-3 h-3 sm:w-4.5 sm:h-4.5')}
                  <span className={`${nameSizeClass} font-black uppercase leading-[1.05] text-neutral-900 w-full`}>
                    {space.shortName}
                  </span>
                </>
              ) : (
                <>
                  <span className={`${nameSizeClass} font-black uppercase leading-[1.05] text-neutral-900 w-full`}>
                    {space.shortName}
                  </span>
                  {!colorMeta && renderSpaceIcon(space, 'w-3 h-3 sm:w-4.5 sm:h-4.5')}
                  <span className="text-[5px] sm:text-[7px] font-extrabold text-neutral-900 leading-none">
                    {priceLabel || '\u00A0'}
                  </span>
                </>
              )}
            </div>
          );

          const verticalBody = (
            <div className="w-full h-full flex flex-col items-center justify-between py-0.5 px-0.5 sm:py-1 sm:px-1 text-center overflow-hidden">
              <span className={`${nameSizeClass} font-black uppercase leading-[1.05] text-neutral-900`}>
                {space.shortName}
              </span>
              {!colorMeta && renderSpaceIcon(space, 'w-3 h-3 sm:w-4 sm:h-4')}
              <span className="text-[5px] sm:text-[7px] font-extrabold text-neutral-900 leading-none">
                {priceLabel || '\u00A0'}
              </span>
            </div>
          );

          return (
            <button
              key={space.id}
              type="button"
              onClick={() => onSelectSpace(space.id)}
              style={{ gridRow: row, gridColumn: col }}
              className={`relative w-full h-full min-w-0 min-h-0 bg-[#d5e8d4] hover:bg-[#e5f3e4] transition-colors cursor-pointer ${
                isCurrentHighlight ? 'animate-tile-pulse bg-[#edf7dc]' : ''
              } ${prop?.mortgaged ? 'opacity-65' : ''}`}
              title={`${space.name}${space.price ? ` — ${formatKwacha(space.price)}` : ''}`}
            >
              {owner && <OwnerPennant side={side} color={owner.token.color} ownerName={owner.name} />}

              <div className="w-full h-full overflow-hidden">
                {side === 'bottom' && (
                  <div className="w-full h-full flex flex-col">
                    {colorMeta && (
                      <div
                        className="shrink-0 w-full h-[22%] border-b-[1.5px] border-neutral-900 flex items-center justify-center"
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
                        className="shrink-0 w-full h-[22%] border-t-[1.5px] border-neutral-900 flex items-center justify-center"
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
                        className="shrink-0 w-[22%] h-full border-l-[1.5px] border-neutral-900 flex flex-col items-center justify-center"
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
                        className="shrink-0 w-[22%] h-full border-r-[1.5px] border-neutral-900 flex flex-col items-center justify-center"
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
                  <span className="bg-red-700/90 text-white text-[5px] sm:text-[6.5px] font-black px-1 rounded -rotate-12">
                    MORT
                  </span>
                </span>
              )}
            </button>
          );
        })}

        {/* ================= FLOATING 3D MOTION TRAIL SVG OVERLAY ================= */}
        {trailCoords && movingToken && (
          <svg
            key={`trail-${movingToken.stepKey}`}
            viewBox="0 0 100 100"
            className="absolute inset-0 w-full h-full pointer-events-none z-25"
          >
            <path
              d={`M ${trailCoords.from.x} ${trailCoords.from.y} Q ${trailCoords.mx} ${trailCoords.my} ${trailCoords.to.x} ${trailCoords.to.y}`}
              fill="none"
              stroke="rgba(255,255,255,0.92)"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeDasharray="120"
              className="animate-trail-swoosh"
              style={{ filter: 'drop-shadow(0 0 3px rgba(255,255,255,0.9))' }}
            />
          </svg>
        )}

        {/* ================= FLOATING 3D SCULPTED PLAYER FIGURINES LAYER ================= */}
        <div className="absolute inset-0 pointer-events-none z-30">
          {state.players
            .filter((p) => !p.bankrupt)
            .map((p) => {
              const pos = visualPositions[p.id];
              const center = getSpaceCenterPercent(pos);
              const siblings = occupantsByPos[pos] ?? [p];
              const idxInTile = siblings.findIndex((s) => s.id === p.id);
              const offset = siblings.length > 1 ? CLUSTER_OFFSETS[idxInTile % CLUSTER_OFFSETS.length] : { dx: 0, dy: 0 };
              const isMoving = movingToken?.playerId === p.id;
              const isActive = p.id === currentPlayer.id;

              const moveTransMs = isMoving ? Math.round(movingToken.hopDurationMs * 0.82) : 240;

              return (
                <div
                  key={p.id}
                  style={{
                    left: `${center.x + offset.dx}%`,
                    top: `${center.y + offset.dy}%`,
                    transition: `left ${moveTransMs}ms cubic-bezier(0.25, 0.46, 0.45, 0.94), top ${moveTransMs}ms cubic-bezier(0.25, 0.46, 0.45, 0.94)`,
                    zIndex: isMoving ? 40 : isActive ? 35 : 30,
                  }}
                  className="absolute -translate-x-1/2 -translate-y-1/2"
                >
                  {/* Colored metallic base ring under active/all pieces for instant identification */}
                  <div
                    key={isMoving ? `hop-${movingToken.stepKey}` : 'idle'}
                    style={
                      isMoving
                        ? ({ '--hop-ms': `${movingToken.hopDurationMs}ms` } as React.CSSProperties)
                        : undefined
                    }
                    className={`relative flex items-center justify-center ${
                      isMoving ? 'animate-token-arc' : ''
                    }`}
                  >
                    <span
                      className="absolute bottom-0 w-[85%] h-[28%] rounded-full opacity-90 border border-black/50"
                      style={{ backgroundColor: p.token.color }}
                    />
                    <TokenPiece
                      tokenId={p.token.id}
                      size="sm"
                      jumping={isMoving}
                      showShadow
                      className="sm:w-8 sm:h-8"
                    />
                  </div>
                </div>
              );
            })}
        </div>

        {/* ================= CELEBRATORY +K2,000 PASS GO POP-UP ================= */}
        {passGoPopKey && (
          <div
            key={passGoPopKey}
            style={{ left: '92%', top: '86%' }}
            className="absolute z-50 pointer-events-none animate-go-pop whitespace-nowrap px-3 py-1 rounded-full bg-gradient-to-r from-emerald-600 to-emerald-500 text-white font-black text-xs sm:text-sm border-2 border-amber-300 shadow-xl"
          >
            +K2,000 PASS GO!
          </div>
        )}
      </div>
    </div>
  );
};
