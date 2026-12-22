import React, { useState } from 'react';
import { Bot, Play, Plus, RotateCcw, Trash2, User } from 'lucide-react';
import { STARTING_CASH, ZAMBIA_TOKENS, formatKwacha } from '../data/zambiaBoard';
import { HouseRules, PlayerSetupConfig } from '../types/game';
import { soundManager } from '../utils/sound';
import { TokenPiece } from './TokenPiece';

interface SetupScreenProps {
  hasSavedGame: boolean;
  onResumeGame: () => void;
  onStartGame: (players: PlayerSetupConfig[], rules: HouseRules) => void;
}

const DEFAULT_NAMES = ['Chanda', 'Mutale', 'Bwalya', 'Mwamba', 'Thandiwe', 'Kabwe'];

export const SetupScreen: React.FC<SetupScreenProps> = ({
  hasSavedGame,
  onResumeGame,
  onStartGame,
}) => {
  const [players, setPlayers] = useState<PlayerSetupConfig[]>([
    { name: 'Chanda', isBot: false, tokenId: ZAMBIA_TOKENS[0].id },
    { name: 'Mutale (Bot)', isBot: true, tokenId: ZAMBIA_TOKENS[1].id },
    { name: 'Bwalya (Bot)', isBot: true, tokenId: ZAMBIA_TOKENS[2].id },
  ]);

  const [rules, setRules] = useState<HouseRules>({
    freeParkingJackpot: true,
    exactGoBonus: false,
    fastStart: false,
  });

  const addPlayer = () => {
    if (players.length >= 6) return;
    soundManager.playUiTick();
    const usedTokens = new Set(players.map((p) => p.tokenId));
    const nextToken = ZAMBIA_TOKENS.find((t) => !usedTokens.has(t.id)) ?? ZAMBIA_TOKENS[0];
    const idx = players.length;
    setPlayers([
      ...players,
      { name: DEFAULT_NAMES[idx] ?? `Player ${idx + 1}`, isBot: true, tokenId: nextToken.id },
    ]);
  };

  const removePlayer = (index: number) => {
    if (players.length <= 2) return;
    soundManager.playUiTick();
    setPlayers(players.filter((_, i) => i !== index));
  };

  const updatePlayer = (index: number, patch: Partial<PlayerSetupConfig>) => {
    setPlayers(players.map((p, i) => (i === index ? { ...p, ...patch } : p)));
  };

  const cycleToken = (index: number) => {
    soundManager.playUiTick();
    const currentIdx = ZAMBIA_TOKENS.findIndex((t) => t.id === players[index].tokenId);
    const nextToken = ZAMBIA_TOKENS[(currentIdx + 1) % ZAMBIA_TOKENS.length];
    updatePlayer(index, { tokenId: nextToken.id });
  };

  return (
    <div className="min-h-screen mukwa-table-bg flex flex-col items-center justify-center p-3 sm:p-6">
      <div className="w-full max-w-2xl bg-[#241912] border border-[#c87d44]/30 rounded-2xl shadow-[0_24px_64px_rgba(0,0,0,0.65)] overflow-hidden animate-sheet-rise">
        {/* Engraved Tabletop Header */}
        <div className="linen-center border-b border-[#3a2b20] px-5 py-4 sm:py-6 text-center relative">
          <div className="absolute inset-2 border border-[#8c6b48]/25 pointer-events-none rounded-lg" />
          <p className="text-[11px] font-medium tracking-[0.2em] text-[#6b523b] mb-1.5">
            Ten Provinces · Kwacha Edition
          </p>
          <div className="inline-block bg-[#942622] border border-[#4a1210] px-6 py-1.5 shadow-[0_6px_18px_rgba(35,18,10,0.28)] rounded-[3px]">
            <div className="border border-[#e6be8a]/50 px-2.5 py-0.5">
              <h1 className="font-display text-xl sm:text-3xl font-bold tracking-[0.06em] text-[#faf4ea]">
                Zambia Monopoly
              </h1>
            </div>
          </div>
          <p className="mt-2 text-xs sm:text-sm text-[#4a392a]">
            All 10 Provinces · 4 Airports · ZESCO &amp; Kafubu Water · Start with{' '}
            <span className="font-mono-num font-semibold text-[#1f1610]">{formatKwacha(STARTING_CASH)}</span>
          </p>
        </div>

        <div className="p-4 sm:p-6 space-y-5">
          {hasSavedGame && (
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-[#1d2e23] border border-[#3d7052]/55 rounded-xl p-3.5">
              <div>
                <p className="text-sm font-semibold text-[#eaf5ee]">Saved match available</p>
                <p className="text-xs text-[#a9c7b4] mt-0.5">
                  Continue your last Zambia Monopoly board right where you stopped.
                </p>
              </div>
              <button
                onClick={() => {
                  soundManager.unlock();
                  soundManager.playUiTick();
                  onResumeGame();
                }}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2 bg-[#236b44] hover:bg-[#2a7d50] text-[#f5efe6] text-xs font-semibold rounded-lg border border-[#6ed198]/25 cursor-pointer transition-colors"
              >
                <RotateCcw className="w-4 h-4" strokeWidth={1.6} />
                Resume match
              </button>
            </div>
          )}

          {/* Players Setup */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-medium text-[#e8d9c8]">
                Players <span className="font-mono-num text-[#a69584]">({players.length}/6)</span>
              </h2>
              {players.length < 6 && (
                <button
                  onClick={addPlayer}
                  className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 bg-[#2f2118] hover:bg-[#3a291e] text-[#f5efe6] border border-[#f5efe6]/12 rounded-lg cursor-pointer transition-colors"
                >
                  <Plus className="w-3.5 h-3.5 text-[#d98a4e]" strokeWidth={1.7} /> Add player
                </button>
              )}
            </div>

            <div className="space-y-2">
              {players.map((p, idx) => {
                const token = ZAMBIA_TOKENS.find((t) => t.id === p.tokenId) ?? ZAMBIA_TOKENS[0];
                return (
                  <div
                    key={idx}
                    className="flex items-center gap-2.5 bg-[#1b130e] border border-[#f5efe6]/10 rounded-xl p-2"
                  >
                    <button
                      type="button"
                      onClick={() => cycleToken(idx)}
                      title={`Change figurine (${token.name})`}
                      className="w-11 h-11 shrink-0 rounded-lg border bg-[#261b14] hover:bg-[#312319] flex items-center justify-center p-1 cursor-pointer transition-colors"
                      style={{ borderColor: `${token.color}aa` }}
                    >
                      <TokenPiece tokenId={token.id} size="md" ringColor={token.color} />
                    </button>

                    <div className="flex-1 min-w-0">
                      <input
                        type="text"
                        value={p.name}
                        onChange={(e) => updatePlayer(idx, { name: e.target.value })}
                        maxLength={20}
                        className="w-full px-2.5 py-1.5 text-sm font-medium bg-[#241912] text-[#f5efe6] placeholder-[#827162] border border-[#f5efe6]/10 rounded-lg focus:outline-none focus:border-[#c87d44]"
                        placeholder={`Player ${idx + 1}`}
                      />
                      <span className="block text-[11px] text-[#9c8c7c] mt-0.5 pl-0.5">
                        {token.name}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        soundManager.playUiTick();
                        updatePlayer(idx, { isBot: !p.isBot });
                      }}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border cursor-pointer shrink-0 transition-colors ${
                        p.isBot
                          ? 'bg-[#2c2015] border-[#c87d44]/40 text-[#e8be8c]'
                          : 'bg-[#192b21] border-[#3d7052]/50 text-[#9be0b7]'
                      }`}
                    >
                      {p.isBot ? <Bot className="w-3.5 h-3.5" strokeWidth={1.6} /> : <User className="w-3.5 h-3.5" strokeWidth={1.6} />}
                      {p.isBot ? 'AI' : 'Human'}
                    </button>

                    <button
                      type="button"
                      onClick={() => removePlayer(idx)}
                      disabled={players.length <= 2}
                      className="p-1.5 text-[#8a7a6a] hover:text-[#e87c74] disabled:opacity-25 cursor-pointer transition-colors"
                      aria-label="Remove player"
                    >
                      <Trash2 className="w-4 h-4" strokeWidth={1.6} />
                    </button>
                  </div>
                );
              })}
            </div>
            <p className="text-xs text-[#9a8a7a] mt-2">
              Select any figurine to cycle through Fish Eagle, Copper Ingot, Ngoma Drum, Safari 4x4, Zambezi Boat, and Proflight Jet.
            </p>
          </div>

          {/* House Rules */}
          <div>
            <h2 className="text-sm font-medium text-[#e8d9c8] mb-2.5">Table rules</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <label className="flex items-start gap-2.5 bg-[#1b130e] border border-[#f5efe6]/10 hover:border-[#c87d44]/45 rounded-xl p-3 cursor-pointer transition-colors">
                <input
                  type="checkbox"
                  checked={rules.freeParkingJackpot}
                  onChange={(e) => setRules({ ...rules, freeParkingJackpot: e.target.checked })}
                  className="mt-0.5 accent-[#c87d44]"
                />
                <div>
                  <span className="block text-xs font-medium text-[#f5efe6]">Free Parking pot</span>
                  <span className="block text-[11px] text-[#9c8c7c] mt-0.5">
                    Taxes and fines collect in Free Parking.
                  </span>
                </div>
              </label>

              <label className="flex items-start gap-2.5 bg-[#1b130e] border border-[#f5efe6]/10 hover:border-[#c87d44]/45 rounded-xl p-3 cursor-pointer transition-colors">
                <input
                  type="checkbox"
                  checked={rules.exactGoBonus}
                  onChange={(e) => setRules({ ...rules, exactGoBonus: e.target.checked })}
                  className="mt-0.5 accent-[#c87d44]"
                />
                <div>
                  <span className="block text-xs font-medium text-[#f5efe6]">K4,000 exact GO</span>
                  <span className="block text-[11px] text-[#9c8c7c] mt-0.5">
                    Double salary for landing right on GO.
                  </span>
                </div>
              </label>

              <label className="flex items-start gap-2.5 bg-[#1b130e] border border-[#f5efe6]/10 hover:border-[#c87d44]/45 rounded-xl p-3 cursor-pointer transition-colors">
                <input
                  type="checkbox"
                  checked={rules.fastStart}
                  onChange={(e) => setRules({ ...rules, fastStart: e.target.checked })}
                  className="mt-0.5 accent-[#c87d44]"
                />
                <div>
                  <span className="block text-xs font-medium text-[#f5efe6]">Fast start</span>
                  <span className="block text-[11px] text-[#9c8c7c] mt-0.5">
                    Each player begins with two random towns.
                  </span>
                </div>
              </label>
            </div>
          </div>

          <button
            onClick={() => {
              soundManager.unlock();
              soundManager.playUiTick();
              onStartGame(players, rules);
            }}
            className="w-full py-3.5 bg-[#c47438] hover:bg-[#d48244] active:scale-[0.99] text-[#170f0a] font-semibold text-sm tracking-wide rounded-xl shadow-[0_8px_24px_rgba(0,0,0,0.4)] flex items-center justify-center gap-2 cursor-pointer transition-[background-color,transform] duration-150"
          >
            <Play className="w-4 h-4 fill-current" />
            Deal board &amp; start game
          </button>
        </div>
      </div>
    </div>
  );
};
