import React, { useState } from 'react';
import { Bot, Play, Plus, RotateCcw, Trash2, User } from 'lucide-react';
import { STARTING_CASH, ZAMBIA_TOKENS, formatKwacha } from '../data/zambiaBoard';
import { HouseRules, PlayerSetupConfig } from '../types/game';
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
    setPlayers(players.filter((_, i) => i !== index));
  };

  const updatePlayer = (index: number, patch: Partial<PlayerSetupConfig>) => {
    setPlayers(players.map((p, i) => (i === index ? { ...p, ...patch } : p)));
  };

  const cycleToken = (index: number) => {
    const currentIdx = ZAMBIA_TOKENS.findIndex((t) => t.id === players[index].tokenId);
    const nextToken = ZAMBIA_TOKENS[(currentIdx + 1) % ZAMBIA_TOKENS.length];
    updatePlayer(index, { tokenId: nextToken.id });
  };

  return (
    <div className="min-h-screen bg-[#dfeadd] flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-2xl bg-[#f7faf6] border-2 border-neutral-900 rounded-xl shadow-[6px_6px_0px_#1a1a1a] overflow-hidden">
        {/* Classic Monopoly Banner Header */}
        <div className="bg-[#cde6d0] border-b-2 border-neutral-900 px-6 py-6 text-center">
          <div className="inline-block bg-[#c62828] border-2 border-neutral-900 px-6 py-2.5 shadow-[3px_3px_0px_#1a1a1a] -rotate-1">
            <h1 className="text-2xl sm:text-3xl font-black tracking-wider text-white uppercase">
              Zambia Monopoly
            </h1>
          </div>
          <p className="mt-3 text-sm font-medium text-neutral-800">
            All 10 Provinces • 4 International &amp; Domestic Airports • ZESCO &amp; Kafubu Water
          </p>
          <p className="text-xs text-neutral-600 mt-0.5">
            Kwacha Edition (10x Scale) — Start with {formatKwacha(STARTING_CASH)}, pass GO for K2,000
          </p>
        </div>

        <div className="p-5 sm:p-6 space-y-6">
          {hasSavedGame && (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-emerald-50 border-2 border-emerald-700 rounded-lg p-3.5">
              <div>
                <p className="text-sm font-bold text-emerald-950">Saved game found</p>
                <p className="text-xs text-emerald-800">Pick up right where you left off in Zambia Monopoly.</p>
              </div>
              <button
                onClick={onResumeGame}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-bold rounded-md border border-neutral-900 cursor-pointer transition"
              >
                <RotateCcw className="w-4 h-4" />
                Resume Game
              </button>
            </div>
          )}

          {/* Players Setup */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-black uppercase tracking-wide text-neutral-800">
                Players ({players.length}/6)
              </h2>
              {players.length < 6 && (
                <button
                  onClick={addPlayer}
                  className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1.5 bg-white hover:bg-neutral-100 border border-neutral-900 rounded cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Player
                </button>
              )}
            </div>

            <div className="space-y-2.5">
              {players.map((p, idx) => {
                const token = ZAMBIA_TOKENS.find((t) => t.id === p.tokenId) ?? ZAMBIA_TOKENS[0];
                return (
                  <div
                    key={idx}
                    className="flex items-center gap-2 sm:gap-3 bg-white border border-neutral-300 rounded-lg p-2"
                  >
                    <button
                      type="button"
                      onClick={() => cycleToken(idx)}
                      title={`Click to change figurine (${token.name})`}
                      className="w-11 h-11 shrink-0 rounded-lg border-2 border-neutral-900 flex items-center justify-center p-1 cursor-pointer hover:scale-105 transition"
                      style={{ backgroundColor: `${token.color}20` }}
                    >
                      <TokenPiece tokenId={token.id} size="md" />
                    </button>

                    <input
                      type="text"
                      value={p.name}
                      onChange={(e) => updatePlayer(idx, { name: e.target.value })}
                      maxLength={20}
                      className="flex-1 min-w-0 px-2.5 py-1.5 text-sm font-semibold border border-neutral-300 rounded focus:outline-none focus:border-neutral-900"
                      placeholder={`Player ${idx + 1}`}
                    />

                    <button
                      type="button"
                      onClick={() => updatePlayer(idx, { isBot: !p.isBot })}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-bold rounded border cursor-pointer shrink-0 ${
                        p.isBot
                          ? 'bg-amber-50 border-amber-600 text-amber-900'
                          : 'bg-emerald-50 border-emerald-700 text-emerald-900'
                      }`}
                    >
                      {p.isBot ? <Bot className="w-3.5 h-3.5" /> : <User className="w-3.5 h-3.5" />}
                      {p.isBot ? 'AI Bot' : 'Human'}
                    </button>

                    <button
                      type="button"
                      onClick={() => removePlayer(idx)}
                      disabled={players.length <= 2}
                      className="p-1.5 text-neutral-400 hover:text-red-600 disabled:opacity-30 cursor-pointer"
                      aria-label="Remove player"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>
            <p className="text-[11px] text-neutral-500 mt-1.5">
              Tip: Tap any 3D figurine to cycle through Fish Eagle, Copper Ingot, Ngoma Drum, Safari 4x4, Zambezi Boat &amp; Proflight Jet.
            </p>
          </div>

          {/* House Rules */}
          <div>
            <h2 className="text-sm font-black uppercase tracking-wide text-neutral-800 mb-2.5">
              Optional House Rules
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <label className="flex items-start gap-2 bg-white border border-neutral-300 rounded-lg p-3 cursor-pointer hover:border-neutral-900">
                <input
                  type="checkbox"
                  checked={rules.freeParkingJackpot}
                  onChange={(e) => setRules({ ...rules, freeParkingJackpot: e.target.checked })}
                  className="mt-0.5 accent-emerald-700"
                />
                <div>
                  <span className="block text-xs font-bold text-neutral-900">Free Parking Pot</span>
                  <span className="block text-[11px] text-neutral-600">Taxes &amp; fines go to Free Parking.</span>
                </div>
              </label>

              <label className="flex items-start gap-2 bg-white border border-neutral-300 rounded-lg p-3 cursor-pointer hover:border-neutral-900">
                <input
                  type="checkbox"
                  checked={rules.exactGoBonus}
                  onChange={(e) => setRules({ ...rules, exactGoBonus: e.target.checked })}
                  className="mt-0.5 accent-emerald-700"
                />
                <div>
                  <span className="block text-xs font-bold text-neutral-900">K4,000 on Exact GO</span>
                  <span className="block text-[11px] text-neutral-600">Double salary when landing right on GO.</span>
                </div>
              </label>

              <label className="flex items-start gap-2 bg-white border border-neutral-300 rounded-lg p-3 cursor-pointer hover:border-neutral-900">
                <input
                  type="checkbox"
                  checked={rules.fastStart}
                  onChange={(e) => setRules({ ...rules, fastStart: e.target.checked })}
                  className="mt-0.5 accent-emerald-700"
                />
                <div>
                  <span className="block text-xs font-bold text-neutral-900">Fast Start</span>
                  <span className="block text-[11px] text-neutral-600">Each player starts with 2 random towns.</span>
                </div>
              </label>
            </div>
          </div>

          <button
            onClick={() => onStartGame(players, rules)}
            className="w-full py-3.5 bg-[#1f6f43] hover:bg-[#175734] text-white font-black text-base uppercase tracking-wider rounded-lg border-2 border-neutral-900 shadow-[3px_3px_0px_#1a1a1a] active:translate-y-0.5 flex items-center justify-center gap-2 cursor-pointer transition"
          >
            <Play className="w-5 h-5 fill-current" />
            Start New Zambia Monopoly Game
          </button>
        </div>
      </div>
    </div>
  );
};
