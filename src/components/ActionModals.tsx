import React from 'react';
import { AlertTriangle, Gavel, Trophy } from 'lucide-react';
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
  /** When playing online, only allow controls when the active actor matches localPlayerId */
  localPlayerId?: string | null;
  /** True while the Chance/Community Chest card is animating downward before resolving */
  dismissingCard?: boolean;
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
  localPlayerId = null,
  dismissingCard = false,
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
  const canControlPlayer = (playerId: string, isBot: boolean) =>
    !isBot && (localPlayerId === null || localPlayerId === playerId);

  // 1. UNOWNED PROPERTY DEED OFFER
  if (state.phase === 'BUY_OR_AUCTION' && state.pendingSpaceId !== null) {
    const space = ZAMBIA_BOARD[state.pendingSpaceId];
    const price = space.price ?? 0;
    const canAfford = currentPlayer.cash >= price;
    const colorMeta = space.colorGroup ? COLOR_GROUP_META[space.colorGroup] : null;

    return (
      <div className="fixed inset-0 z-40 bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4 pointer-events-auto">
        <div className="w-full max-w-[300px] sm:max-w-[320px] flex flex-col items-center gap-3 animate-sheet-rise">
          {/* Physical Linen Title Deed Card */}
          <div className="w-full linen-tile rounded-xl border border-[#3a2b20] shadow-[0_24px_56px_rgba(0,0,0,0.65)] p-2.5 text-[#1f1610]">
            <div className="border border-[#5e4733]/45 rounded-lg p-3 space-y-2.5">
              {/* Property Banner */}
              <div
                className="py-2.5 px-3 text-center rounded-md border border-black/20"
                style={{
                  backgroundColor: colorMeta ? colorMeta.hex : '#ded4c2',
                  color: colorMeta ? colorMeta.textHex : '#1f1610',
                }}
              >
                <p className="text-[10px] font-medium tracking-[0.14em] opacity-85">
                  {space.province ? `${space.province} Province` : space.type === 'airport' ? 'Airport' : 'Utility'}
                </p>
                <h3 className="font-display text-base sm:text-lg font-bold leading-snug mt-0.5">
                  {space.name}
                </h3>
              </div>

              {/* Price & Mortgage */}
              <div className="bg-[#e8dfcf] rounded-md px-3 py-2 text-xs space-y-1 border border-[#8c6b48]/25">
                <div className="flex justify-between">
                  <span className="text-[#5e4733]">Purchase price</span>
                  <span className="font-mono-num font-semibold text-[#1f1610]">{formatKwacha(price)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6e5742]">Mortgage value</span>
                  <span className="font-mono-num text-[#4a392a]">{formatKwacha(space.mortgageValue ?? 0)}</span>
                </div>
              </div>

              {/* Rent Schedule */}
              {space.type === 'property' && space.rents && (
                <div className="text-xs space-y-1 px-1 text-[#3a2b20]">
                  <div className="flex justify-between">
                    <span>Base rent</span>
                    <span className="font-mono-num font-semibold">{formatKwacha(space.rents[0])}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>With colour set</span>
                    <span className="font-mono-num font-semibold">{formatKwacha(space.rents[0] * 2)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>1 / 2 / 3 Houses</span>
                    <span className="font-mono-num font-medium">
                      {formatKwacha(space.rents[1])} / {formatKwacha(space.rents[2])} / {formatKwacha(space.rents[3])}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>4 Houses / Hotel</span>
                    <span className="font-mono-num font-semibold text-[#942622]">
                      {formatKwacha(space.rents[4])} / {formatKwacha(space.rents[5])}
                    </span>
                  </div>
                  <div className="border-t border-[#8c6b48]/25 pt-1.5 mt-1.5 flex justify-between text-[11px] text-[#5e4733]">
                    <span>House cost</span>
                    <span className="font-mono-num font-semibold">{formatKwacha(space.houseCost ?? 0)}</span>
                  </div>
                </div>
              )}

              {space.type === 'airport' && (
                <div className="text-xs space-y-1 px-1 text-[#3a2b20]">
                  {AIRPORT_RENTS.map((r, i) => (
                    <div key={i} className="flex justify-between">
                      <span>
                        {i + 1} Airport{i > 0 ? 's' : ''}
                      </span>
                      <span className="font-mono-num font-semibold">{formatKwacha(r)}</span>
                    </div>
                  ))}
                </div>
              )}

              {space.type === 'utility' && (
                <p className="text-xs text-center text-[#4a392a] px-1 py-1 leading-relaxed">
                  1 utility: <span className="font-mono-num font-semibold">{UTILITY_MULTIPLIER_ONE}x</span> dice roll.
                  <br />
                  Both utilities: <span className="font-mono-num font-semibold">{UTILITY_MULTIPLIER_TWO}x</span> dice roll.
                </p>
              )}
            </div>
          </div>

          {/* Grounded Mukwa Action Bar */}
          {canControlPlayer(currentPlayer.id, currentPlayer.isBot) ? (
            <div className="w-full flex items-center gap-2 bg-[#211711]/95 border border-[#c87d44]/35 p-2 rounded-xl shadow-2xl">
              <button
                onClick={onBuy}
                disabled={!canAfford}
                className="flex-1 py-2.5 px-3 rounded-lg bg-[#c47438] hover:bg-[#d48244] disabled:bg-[#3a2d24] disabled:text-[#8c7c6e] text-[#170f0a] font-semibold text-xs sm:text-sm cursor-pointer transition-colors"
              >
                Buy · <span className="font-mono-num">{formatKwacha(price)}</span>
              </button>
              <button
                onClick={onStartAuction}
                className="py-2.5 px-4 rounded-lg bg-[#2f2219] hover:bg-[#3d2d22] text-[#f5efe6] font-medium text-xs sm:text-sm border border-[#f5efe6]/12 flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <Gavel className="w-4 h-4 text-[#d98a4e]" strokeWidth={1.6} />
                Auction
              </button>
            </div>
          ) : (
            <div className="bg-[#211711]/95 border border-[#f5efe6]/12 text-[#e8d9c8] px-4 py-2 rounded-lg text-xs flex items-center gap-2 shadow-lg">
              <TokenPiece tokenId={currentPlayer.token.id} size="xs" />
              <span>{currentPlayer.name} is considering {space.shortName}</span>
            </div>
          )}
        </div>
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
      <div className="fixed inset-0 z-40 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4">
        <div className="bg-[#241912] border border-[#c87d44]/40 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden animate-sheet-rise">
          <div className="bg-[#1b120d] border-b border-[#f5efe6]/10 px-5 py-3.5 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Gavel className="w-4 h-4 text-[#d98a4e]" strokeWidth={1.6} />
              <h3 className="font-display font-semibold text-base text-[#f5efe6]">
                Auction · {space.name}
              </h3>
            </div>
            <span className="text-xs text-[#a69584] font-mono-num">
              {activeBidderIds.length} active
            </span>
          </div>

          <div className="p-5 space-y-4">
            <div className="grid grid-cols-2 gap-3 text-center">
              <div className="bg-[#1b130e] border border-[#f5efe6]/10 rounded-xl p-3">
                <p className="text-[11px] text-[#9c8c7c]">Highest bid</p>
                <p className="font-mono-num text-xl font-semibold text-[#6ed198] mt-0.5">
                  {formatKwacha(highestBid)}
                </p>
                <p className="text-[11px] text-[#c8b6a3] flex items-center justify-center gap-1 mt-1">
                  {leader ? (
                    <>
                      <TokenPiece tokenId={leader.token.id} size="xs" />
                      <span>{leader.name}</span>
                    </>
                  ) : (
                    'Opening bid'
                  )}
                </p>
              </div>
              <div className="bg-[#1b130e] border border-[#f5efe6]/10 rounded-xl p-3">
                <p className="text-[11px] text-[#9c8c7c]">List price</p>
                <p className="font-mono-num text-xl font-semibold text-[#f5efe6] mt-0.5">
                  {formatKwacha(space.price ?? 0)}
                </p>
                <p className="text-[11px] text-[#9c8c7c] mt-1">
                  {space.province ?? 'Zambia'}
                </p>
              </div>
            </div>

            {activeBidder && (
              <div className="border-t border-[#f5efe6]/10 pt-4">
                <p className="text-xs text-[#c8b6a3] mb-3 flex items-center justify-center gap-1.5">
                  <span>Up to bid</span>
                  <span className="font-semibold text-[#f5efe6] inline-flex items-center gap-1">
                    <TokenPiece tokenId={activeBidder.token.id} size="xs" />
                    {activeBidder.name}
                  </span>
                  <span className="font-mono-num text-[#9c8c7c]">({formatKwacha(activeBidder.cash)})</span>
                </p>

                {!canControlPlayer(activeBidder.id, activeBidder.isBot) ? (
                  <p className="text-xs text-center text-[#d9a870] py-2">
                    {activeBidder.name} is weighing a bid...
                  </p>
                ) : (
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      onClick={() => onBid(activeBidder.id, minNext100)}
                      disabled={activeBidder.cash < minNext100}
                      className="py-2.5 bg-[#236b44] hover:bg-[#2a7d50] disabled:bg-[#33271f] disabled:text-[#7c6d5f] text-[#f5efe6] font-mono-num font-semibold text-xs rounded-lg cursor-pointer transition-colors"
                    >
                      {formatKwacha(minNext100)}
                    </button>
                    <button
                      onClick={() => onBid(activeBidder.id, minNext500)}
                      disabled={activeBidder.cash < minNext500}
                      className="py-2.5 bg-[#c47438] hover:bg-[#d48244] disabled:bg-[#33271f] disabled:text-[#7c6d5f] text-[#170f0a] font-mono-num font-semibold text-xs rounded-lg cursor-pointer transition-colors"
                    >
                      {formatKwacha(minNext500)}
                    </button>
                    <button
                      onClick={() => onPassAuction(activeBidder.id)}
                      className="py-2.5 bg-[#2e2018] hover:bg-[#3d2920] text-[#e88f87] font-medium text-xs rounded-lg border border-[#e88f87]/25 cursor-pointer transition-colors"
                    >
                      Pass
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

  // 3. CHANCE / COMMUNITY CHEST PHYSICAL LINEN CARD FLIP
  if (state.phase === 'ACTION_CARD' && state.activeCard) {
    const isChance = state.activeCard.deck === 'chance';
    return (
      <div
        className={`fixed inset-0 z-40 flex items-center justify-center p-4 transition-opacity duration-250 ${
          dismissingCard ? 'bg-black/0 backdrop-blur-none pointer-events-none' : 'bg-black/55 backdrop-blur-[2px]'
        }`}
      >
        <div
          key={state.activeCard.id}
          className={`linen-tile rounded-xl shadow-[0_24px_56px_rgba(0,0,0,0.65)] border border-[#3a2b20] w-full max-w-sm p-3 text-[#1f1610] ${
            dismissingCard ? 'animate-card-dismiss-down' : 'animate-card-flip'
          }`}
        >
          <div
            className="rounded-lg border p-5 text-center space-y-3"
            style={{ borderColor: isChance ? 'rgba(181, 92, 36, 0.55)' : 'rgba(36, 81, 99, 0.5)' }}
          >
            <span
              className="inline-block text-[11px] font-semibold tracking-[0.18em] px-2.5 py-0.5 rounded"
              style={{
                backgroundColor: isChance ? 'rgba(181, 92, 36, 0.14)' : 'rgba(36, 81, 99, 0.14)',
                color: isChance ? '#8f4414' : '#1e4a5c',
              }}
            >
              {isChance ? 'CHANCE' : 'COMMUNITY CHEST'}
            </span>

            <h3 className="font-display text-lg font-bold text-[#1f1610] leading-snug">
              {state.activeCard.title}
            </h3>

            <p className="text-sm text-[#4a392a] leading-relaxed text-balance">
              {state.activeCard.description}
            </p>

            {canControlPlayer(currentPlayer.id, currentPlayer.isBot) ? (
              <button
                onClick={onResolveCard}
                disabled={dismissingCard}
                className="mt-2 px-8 py-2.5 rounded-lg bg-[#241912] hover:bg-[#36261b] disabled:opacity-50 text-[#f5efe6] font-medium text-sm cursor-pointer transition-colors"
              >
                Continue
              </button>
            ) : (
              <p className="text-xs text-[#6e5742] pt-1">
                {currentPlayer.name} drew this card
              </p>
            )}
          </div>
        </div>
      </div>
    );
  }

  // 4. DEBT RESOLUTION MODAL
  if (state.phase === 'DEBT' && state.pendingDebt) {
    const debtor = getPlayerById(state, state.pendingDebt.debtorId);
    if (debtor && canControlPlayer(debtor.id, debtor.isBot)) {
      const canPayNow = debtor.cash >= state.pendingDebt.amount;
      return (
        <div className="fixed inset-0 z-40 bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-[#241912] border border-[#b8463e]/60 rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden animate-sheet-rise">
            <div className="bg-[#521d19] border-b border-[#b8463e]/40 px-4 py-3 flex items-center justify-center gap-2">
              <AlertTriangle className="w-4 h-4 text-[#f5b4ad]" strokeWidth={1.6} />
              <h3 className="font-display font-semibold text-sm text-[#faf4ea]">Kwacha shortfall</h3>
            </div>
            <div className="p-5 space-y-4 text-center">
              <p className="text-sm text-[#e8d9c8] leading-relaxed">
                <span className="font-semibold text-[#f5efe6]">{debtor.name}</span> owes{' '}
                <span className="font-mono-num font-semibold text-[#f08078]">
                  {formatKwacha(state.pendingDebt.amount)}
                </span>{' '}
                for {state.pendingDebt.reason}.
              </p>
              <p className="text-xs text-[#a69584]">
                Available cash:{' '}
                <span className="font-mono-num font-semibold text-[#e6c391]">
                  {formatKwacha(debtor.cash)}
                </span>
              </p>

              <div className="space-y-2 pt-1">
                {canPayNow ? (
                  <button
                    onClick={onPayDebt}
                    className="w-full py-2.5 bg-[#236b44] hover:bg-[#2a7d50] text-[#f5efe6] font-semibold text-sm rounded-lg cursor-pointer transition-colors"
                  >
                    Pay <span className="font-mono-num">{formatKwacha(state.pendingDebt.amount)}</span>
                  </button>
                ) : (
                  <button
                    onClick={onOpenProperties}
                    className="w-full py-2.5 bg-[#c47438] hover:bg-[#d48244] text-[#170f0a] font-semibold text-sm rounded-lg cursor-pointer transition-colors"
                  >
                    Mortgage or sell buildings
                  </button>
                )}

                <button
                  onClick={onDeclareBankruptcy}
                  className="w-full py-2 bg-[#2e1b18] hover:bg-[#3d231f] text-[#e88f87] font-medium text-xs rounded-lg border border-[#b8463e]/35 cursor-pointer transition-colors"
                >
                  Declare bankruptcy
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
      <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4">
        <div className="bg-[#241912] border border-[#c87d44]/50 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden text-center animate-sheet-rise">
          <div className="bg-[#1b2e22] border-b border-[#c87d44]/30 px-6 py-6">
            <Trophy className="w-8 h-8 mx-auto text-[#e6be8a] mb-2" strokeWidth={1.6} />
            <h2 className="font-display text-2xl font-bold text-[#faf4ea] flex items-center justify-center gap-2">
              {winner && <TokenPiece tokenId={winner.token.id} size="md" ringColor={winner.token.color} />}
              <span>{winner?.name} wins</span>
            </h2>
            <p className="text-xs text-[#a9c7b4] mt-1">
              Zambia Monopoly finished in {state.turnNumber} turns
            </p>
          </div>

          <div className="p-5 space-y-4">
            <div className="space-y-1.5 text-left">
              {ranked.map((p, idx) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between px-3 py-2 bg-[#1b130e] border border-[#f5efe6]/10 rounded-lg text-xs"
                >
                  <span className="font-medium text-[#f5efe6] flex items-center gap-2">
                    <span className="font-mono-num text-[#9c8c7c]">#{idx + 1}</span>
                    <TokenPiece tokenId={p.token.id} size="xs" />
                    <span>
                      {p.name} {p.bankrupt ? '(Bankrupt)' : ''}
                    </span>
                  </span>
                  <span className="font-mono-num font-semibold text-[#e6c391]">
                    {formatKwacha(getPlayerNetWorth(state, p.id))}
                  </span>
                </div>
              ))}
            </div>

            <button
              onClick={onNewGame}
              className="w-full py-3 bg-[#c47438] hover:bg-[#d48244] text-[#170f0a] font-semibold text-sm rounded-xl cursor-pointer transition-colors"
            >
              Play again
            </button>
          </div>
        </div>
      </div>
    );
  }

  return null;
};
