import React from 'react';
import { Gavel, Trophy, AlertTriangle } from 'lucide-react';
import {
  AIRPORT_RENTS,
  COLOR_GROUP_META,
  UTILITY_MULTIPLIER_ONE,
  UTILITY_MULTIPLIER_TWO,
  ZAMBIA_BOARD,
  formatKwacha,
} from '../data/zambiaBoard';
import { getPlayerById, getPlayerNetWorth } from '../engine/gameEngine';
import { GameState } from '../types/game';
import { TokenPiece } from './TokenPiece';

interface ActionModalsProps {
  state: GameState;
  onBuy: () => void;
  onStartAuction: () => void;
  onBid: (playerId: string, amount: number) => void;
  onPassAuction: (playerId: string) => void;
  onResolveCard: () => void;
  onPayDebt: () => void;
  onDeclareBankruptcy: () => void;
  onOpenProperties: () => void;
  onNewGame: () => void;
}

export const ActionModals: React.FC<ActionModalsProps> = ({
  state,
  onBuy,
  onStartAuction,
  onBid,
  onPassAuction,
  onResolveCard,
  onPayDebt,
  onDeclareBankruptcy,
  onOpenProperties,
  onNewGame,
}) => {
  const currentPlayer = state.players[state.currentPlayerIndex];

  // 1. FOR SALE OVERLAY (matches mobile screenshots: colored "For sale" ribbon + tilted classic deed + big BUY / AUCTION pills!)
  if (state.phase === 'BUY_OR_AUCTION' && state.pendingSpaceId !== null) {
    const space = ZAMBIA_BOARD[state.pendingSpaceId];
    const price = space.price ?? 0;
    const canAfford = currentPlayer.cash >= price;
    const colorMeta = space.colorGroup ? COLOR_GROUP_META[space.colorGroup] : null;

    return (
      <div className="fixed inset-0 z-40 bg-black/35 backdrop-blur-[1px] flex flex-col items-center justify-between py-4 px-3 pointer-events-auto">
        {/* Top Colored "For sale" Ribbon */}
        <div className="flex flex-col items-center">
          <div
            className="w-11 h-11 rounded-full bg-white border-2 shadow flex items-center justify-center -mb-2 z-10 p-1"
            style={{ borderColor: currentPlayer.token.color }}
          >
            <TokenPiece tokenId={currentPlayer.token.id} size="md" />
          </div>
          <div
            className="px-10 py-1.5 text-white font-black text-base tracking-wide shadow-lg"
            style={{
              backgroundColor: currentPlayer.token.color,
              clipPath: 'polygon(0 0, 100% 0, 94% 50%, 100% 100%, 0 100%, 6% 50%)',
            }}
          >
            For sale
          </div>
        </div>

        {/* Center Tilted Title Deed + Price Speech Bubble */}
        <div className="flex items-center justify-center gap-3 max-w-full my-auto">
          <div className="bg-white border-2 border-neutral-900 rounded-md shadow-2xl w-[220px] sm:w-[250px] p-2 -rotate-2">
            <div className="border border-neutral-800 p-2 space-y-1.5">
              {/* Header */}
              <div
                className="py-2 px-2 text-center border border-neutral-900"
                style={{
                  backgroundColor: colorMeta ? colorMeta.hex : '#e5e7eb',
                  color: colorMeta ? colorMeta.textHex : '#111111',
                }}
              >
                <p className="text-[9px] font-bold uppercase tracking-widest opacity-85">
                  {space.province ? `${space.province}` : space.type}
                </p>
                <h3 className="text-sm sm:text-base font-black uppercase leading-tight">{space.name}</h3>
              </div>

              {/* Price & Mortgage */}
              <div className="text-[11px] bg-neutral-100 rounded px-2 py-1 space-y-0.5">
                <div className="flex justify-between font-bold">
                  <span>Purchase Price</span>
                  <span>{formatKwacha(price)}</span>
                </div>
                <div className="flex justify-between text-neutral-600">
                  <span>Mortgage Value</span>
                  <span>{formatKwacha(space.mortgageValue ?? 0)}</span>
                </div>
              </div>

              {/* Rent Schedule */}
              {space.type === 'property' && space.rents && (
                <div className="text-[10.5px] space-y-0.5 px-1 text-neutral-800">
                  <div className="flex justify-between">
                    <span>Rent</span>
                    <span className="font-bold">{formatKwacha(space.rents[0])}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>With colour set</span>
                    <span className="font-bold">{formatKwacha(space.rents[0] * 2)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>1 / 2 / 3 Houses</span>
                    <span className="font-bold">
                      {formatKwacha(space.rents[1])} / {formatKwacha(space.rents[2])} / {formatKwacha(space.rents[3])}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>4 Houses / Hotel</span>
                    <span className="font-bold text-red-700">
                      {formatKwacha(space.rents[4])} / {formatKwacha(space.rents[5])}
                    </span>
                  </div>
                  <div className="border-t border-neutral-200 pt-1 mt-1 flex justify-between text-[10px] text-neutral-600">
                    <span>House cost</span>
                    <span className="font-bold">{formatKwacha(space.houseCost ?? 0)}</span>
                  </div>
                </div>
              )}

              {space.type === 'airport' && (
                <div className="text-[10.5px] space-y-0.5 px-1">
                  {AIRPORT_RENTS.map((r, i) => (
                    <div key={i} className="flex justify-between">
                      <span>{i + 1} Airport{i > 0 ? 's' : ''}</span>
                      <span className="font-bold">{formatKwacha(r)}</span>
                    </div>
                  ))}
                </div>
              )}

              {space.type === 'utility' && (
                <p className="text-[10.5px] text-center text-neutral-700 px-1 py-1 leading-snug">
                  1 Utility: <strong>{UTILITY_MULTIPLIER_ONE}x</strong> dice roll.
                  <br />
                  Both (ZESCO &amp; Kafubu Water): <strong>{UTILITY_MULTIPLIER_TWO}x</strong> dice roll.
                </p>
              )}
            </div>
          </div>

          {/* Speech Bubble Price Callout */}
          <div className="hidden xs:flex sm:flex flex-col items-center">
            <div className="bg-white rounded-2xl px-4 py-2.5 shadow-xl border border-neutral-200 relative">
              <span className="text-lg font-black text-neutral-900">{formatKwacha(price)}</span>
            </div>
          </div>
        </div>

        {/* Bottom Action Pill Bar (Human) OR Bot Status Toast */}
        {!currentPlayer.isBot ? (
          <div className="flex items-center justify-center gap-3 bg-white/95 px-4 py-2.5 rounded-full shadow-2xl border border-neutral-200">
            <button
              onClick={onBuy}
              disabled={!canAfford}
              className="px-6 py-2.5 rounded-full bg-gradient-to-b from-[#e53935] to-[#b71c1c] hover:brightness-110 disabled:from-neutral-400 disabled:to-neutral-500 text-white font-black text-sm uppercase tracking-wide shadow-md cursor-pointer transition active:scale-95"
            >
              BUY {formatKwacha(price)}
            </button>
            <button
              onClick={onStartAuction}
              className="px-6 py-2.5 rounded-full bg-white hover:bg-neutral-100 text-[#c62828] font-black text-sm uppercase tracking-wide shadow-md border border-neutral-300 flex items-center gap-1.5 cursor-pointer transition active:scale-95"
            >
              <Gavel className="w-4 h-4" />
              AUCTION
            </button>
          </div>
        ) : (
          <div className="bg-[#3b5241]/90 text-white px-6 py-2 rounded-full text-xs sm:text-sm font-bold shadow-lg">
            {currentPlayer.name} is considering buying {space.shortName}...
          </div>
        )}
      </div>
    );
  }

  // 2. LIVE AUCTION MODAL
  if (state.phase === 'AUCTION' && state.auction) {
    const { spaceId, highestBid, highestBidderId, activeBidderIds, currentBidderIndex } = state.auction;
    const space = ZAMBIA_BOARD[spaceId];
    const activeBidderId = activeBidderIds[currentBidderIndex];
    const activeBidder = getPlayerById(state, activeBidderId);
    const leader = highestBidderId ? getPlayerById(state, highestBidderId) : null;
    const minNext100 = highestBid === 0 ? 100 : highestBid + 100;
    const minNext500 = highestBid === 0 ? 500 : highestBid + 500;

    return (
      <div className="fixed inset-0 z-40 bg-black/50 flex items-center justify-center p-4">
        <div className="bg-white border-2 border-neutral-900 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
          <div className="bg-gradient-to-r from-[#d32f2f] to-[#b71c1c] text-white px-4 py-3 flex items-center justify-center gap-2">
            <Gavel className="w-5 h-5" />
            <h3 className="font-black uppercase text-sm tracking-wide">
              Auction: {space.name}
            </h3>
          </div>

          <div className="p-4 space-y-4">
            <div className="grid grid-cols-2 gap-3 text-center">
              <div className="bg-neutral-50 border border-neutral-200 rounded-xl p-2.5">
                <p className="text-[10px] font-bold uppercase text-neutral-500">Highest Bid</p>
                <p className="text-xl font-black text-emerald-700">{formatKwacha(highestBid)}</p>
                <p className="text-[11px] font-semibold text-neutral-600 flex items-center justify-center gap-1">
                  {leader ? (
                    <>
                      <TokenPiece tokenId={leader.token.id} size="xs" />
                      <span>{leader.name}</span>
                    </>
                  ) : (
                    'No bids yet'
                  )}
                </p>
              </div>
              <div className="bg-neutral-50 border border-neutral-200 rounded-xl p-2.5">
                <p className="text-[10px] font-bold uppercase text-neutral-500">List Price</p>
                <p className="text-xl font-black text-neutral-800">{formatKwacha(space.price ?? 0)}</p>
                <p className="text-[11px] font-semibold text-neutral-600">
                  {activeBidderIds.length} bidder{activeBidderIds.length !== 1 ? 's' : ''} left
                </p>
              </div>
            </div>

            {activeBidder && (
              <div className="border-t border-neutral-200 pt-3">
                <p className="text-xs font-bold text-neutral-700 mb-3 flex items-center justify-center gap-1.5">
                  <span>Up to bid:</span>
                  <span className="font-black inline-flex items-center gap-1" style={{ color: activeBidder.token.color }}>
                    <TokenPiece tokenId={activeBidder.token.id} size="xs" />
                    {activeBidder.name}
                  </span>
                  <span>({formatKwacha(activeBidder.cash)})</span>
                </p>

                {activeBidder.isBot ? (
                  <p className="text-xs text-center text-amber-800 font-semibold animate-pulse py-2">
                    {activeBidder.name} is bidding...
                  </p>
                ) : (
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      onClick={() => onBid(activeBidder.id, minNext100)}
                      disabled={activeBidder.cash < minNext100}
                      className="py-2.5 bg-emerald-700 hover:bg-emerald-800 disabled:bg-neutral-300 text-white font-black text-xs rounded-full shadow cursor-pointer"
                    >
                      {formatKwacha(minNext100)}
                    </button>
                    <button
                      onClick={() => onBid(activeBidder.id, minNext500)}
                      disabled={activeBidder.cash < minNext500}
                      className="py-2.5 bg-emerald-800 hover:bg-emerald-900 disabled:bg-neutral-300 text-white font-black text-xs rounded-full shadow cursor-pointer"
                    >
                      {formatKwacha(minNext500)}
                    </button>
                    <button
                      onClick={() => onPassAuction(activeBidder.id)}
                      className="py-2.5 bg-red-50 hover:bg-red-100 text-red-700 font-black text-xs rounded-full border border-red-300 cursor-pointer"
                    >
                      PASS
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // 3. CHANCE / COMMUNITY CHEST CARD MODAL (crisp white card matching screenshot #7!)
  if (state.phase === 'ACTION_CARD' && state.activeCard) {
    const isChance = state.activeCard.deck === 'chance';
    return (
      <div className="fixed inset-0 z-40 bg-black/40 flex items-center justify-center p-4">
        <div className="bg-white rounded-xl shadow-2xl border-2 border-neutral-900 w-full max-w-sm p-6 text-center space-y-3">
          <h3 className="text-xl font-black uppercase tracking-widest text-neutral-900">
            {isChance ? 'CHANCE' : 'COMMUNITY CHEST'}
          </h3>
          <p className="text-sm font-black uppercase text-neutral-800">{state.activeCard.title}</p>
          <p className="text-sm text-neutral-700 leading-relaxed">{state.activeCard.description}</p>
          {!currentPlayer.isBot ? (
            <button
              onClick={onResolveCard}
              className="mt-2 px-8 py-2.5 rounded-full bg-gradient-to-b from-[#e53935] to-[#b71c1c] text-white font-black text-sm uppercase tracking-wide shadow-md cursor-pointer active:scale-95"
            >
              OK
            </button>
          ) : (
            <p className="text-xs font-bold text-neutral-500 animate-pulse pt-1">
              {currentPlayer.name} drew this card...
            </p>
          )}
        </div>
      </div>
    );
  }

  // 4. DEBT RESOLUTION MODAL
  if (state.phase === 'DEBT' && state.pendingDebt) {
    const debtor = getPlayerById(state, state.pendingDebt.debtorId);
    if (debtor && !debtor.isBot) {
      const canPayNow = debtor.cash >= state.pendingDebt.amount;
      return (
        <div className="fixed inset-0 z-40 bg-black/55 flex items-center justify-center p-4">
          <div className="bg-white border-2 border-neutral-900 rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden">
            <div className="bg-red-600 text-white px-4 py-3 flex items-center justify-center gap-2">
              <AlertTriangle className="w-5 h-5" />
              <h3 className="font-black uppercase text-sm">Kwacha Shortfall!</h3>
            </div>
            <div className="p-4 space-y-3 text-center">
              <p className="text-sm text-neutral-800">
                <strong>{debtor.name}</strong> owes{' '}
                <strong className="text-red-700">{formatKwacha(state.pendingDebt.amount)}</strong> for{' '}
                {state.pendingDebt.reason}.
              </p>
              <p className="text-xs font-semibold text-neutral-600">
                Current Cash: {formatKwacha(debtor.cash)}
              </p>

              <div className="space-y-2 pt-1">
                {canPayNow ? (
                  <button
                    onClick={onPayDebt}
                    className="w-full py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white font-black text-sm rounded-full shadow cursor-pointer"
                  >
                    Pay {formatKwacha(state.pendingDebt.amount)}
                  </button>
                ) : (
                  <button
                    onClick={onOpenProperties}
                    className="w-full py-2.5 bg-amber-100 hover:bg-amber-200 text-amber-950 font-black text-sm rounded-full border border-amber-400 cursor-pointer"
                  >
                    Mortgage / Sell Houses
                  </button>
                )}

                <button
                  onClick={onDeclareBankruptcy}
                  className="w-full py-2 bg-red-50 hover:bg-red-100 text-red-700 font-bold text-xs rounded-full border border-red-300 cursor-pointer"
                >
                  Declare Bankruptcy
                </button>
              </div>
            </div>
          </div>
        </div>
      );
    }
  }

  // 5. GAME OVER VICTORY MODAL
  if (state.phase === 'GAME_OVER' && state.winnerId) {
    const winner = getPlayerById(state, state.winnerId);
    const ranked = [...state.players].sort(
      (a, b) => getPlayerNetWorth(state, b.id) - getPlayerNetWorth(state, a.id),
    );
    return (
      <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
        <div className="bg-white border-2 border-neutral-900 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden text-center">
          <div className="bg-[#1f6f43] text-white px-6 py-5">
            <Trophy className="w-10 h-10 mx-auto text-amber-300 mb-2" />
            <h2 className="text-2xl font-black uppercase tracking-wide flex items-center justify-center gap-2">
              {winner && <TokenPiece tokenId={winner.token.id} size="md" />}
              <span>{winner?.name} Wins!</span>
            </h2>
            <p className="text-xs text-emerald-100 mt-1">
              Tycoon of Zambia Monopoly in {state.turnNumber} turns
            </p>
          </div>

          <div className="p-5 space-y-4">
            <div className="space-y-1.5 text-left">
              {ranked.map((p, idx) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between px-3 py-2 bg-neutral-50 border border-neutral-200 rounded-lg text-xs"
                >
                  <span className="font-bold flex items-center gap-1.5">
                    <span>#{idx + 1}</span>
                    <TokenPiece tokenId={p.token.id} size="xs" />
                    <span>{p.name} {p.bankrupt ? '(Bankrupt)' : ''}</span>
                  </span>
                  <span className="font-black text-emerald-800">
                    {formatKwacha(getPlayerNetWorth(state, p.id))}
                  </span>
                </div>
              ))}
            </div>

            <button
              onClick={onNewGame}
              className="w-full py-3 bg-[#1f6f43] hover:bg-[#175734] text-white font-black text-sm uppercase rounded-full shadow cursor-pointer"
            >
              Play Again
            </button>
          </div>
        </div>
      </div>
    );
  }

  return null;
};
